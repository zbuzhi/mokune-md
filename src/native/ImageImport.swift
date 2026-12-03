import Foundation

enum ImageImportError:Error{case unsupported,tooLarge,unsafeAssets,empty,cancelled,changed}
enum AttachmentCollisionChoice{case keepBoth,reuse,cancel}
struct ImageImport {
    static let extensions:Set<String>=["png","jpg","jpeg","gif","webp","avif","svg","heic"]
    static func encodeReference(_ path:String)->String{
        var allowed=CharacterSet.urlPathAllowed;allowed.remove(charactersIn:"%?#()[]\\")
        return path.addingPercentEncoding(withAllowedCharacters:allowed) ?? path
    }
    static func relink(_ selected:URL,beside document:URL,scope:URL)throws->(reference:String,name:String){
        let root=document.deletingLastPathComponent().standardizedFileURL.resolvingSymlinksInPath()
        let source=selected.standardizedFileURL.resolvingSymlinksInPath()
        let validation=try LocalImageResolver.lookup(source.absoluteString,root:source.deletingLastPathComponent()).get()
        if LocalImageResolver.resolve(validation.absoluteString,root:root,allowedRoot:scope)==nil {
            return try copy(selected,beside:document)
        }
        let base=root.pathComponents,target=validation.pathComponents
        let common=zip(base,target).prefix(while:{$0.0==$0.1}).count
        let relative=(Array(repeating:"..",count:base.count-common)+target.dropFirst(common)).joined(separator:"/")
        return (encodeReference(relative),validation.lastPathComponent)
    }
    static func copy(_ source:URL,beside document:URL,allowAny:Bool=false,onCollision:((String,Bool)throws->AttachmentCollisionChoice)?=nil)throws->(reference:String,name:String){
        guard allowAny||extensions.contains(source.pathExtension.lowercased()) else{throw ImageImportError.unsupported}
        let values=try source.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.isPackageKey]);guard values.isRegularFile==true,values.isSymbolicLink != true,values.isPackage != true else{throw ImageImportError.unsupported}
        let sourceHandle=try FileHandle(forReadingFrom:source);defer{try? sourceHandle.close()}
        let data=try sourceHandle.read(upToCount:20*1024*1024+1) ?? Data()
        return try write(data,name:source.lastPathComponent,beside:document,allowAny:allowAny,onCollision:onCollision)
    }
    static func write(_ data:Data,name:String,beside document:URL,allowAny:Bool=false,onCollision:((String,Bool)throws->AttachmentCollisionChoice)?=nil)throws->(reference:String,name:String){
        let source=URL(fileURLWithPath:name)
        guard allowAny||extensions.contains(source.pathExtension.lowercased()) else{throw ImageImportError.unsupported}
        guard allowAny || !data.isEmpty else{throw ImageImportError.empty};guard data.count<=20*1024*1024 else{throw ImageImportError.tooLarge}
        let root=document.deletingLastPathComponent().standardizedFileURL.resolvingSymlinksInPath(),assets=root.appendingPathComponent("assets",isDirectory:true),manager=FileManager.default
        func verifyAssets()throws {
            let values=try assets.resourceValues(forKeys:[.isSymbolicLinkKey,.isDirectoryKey])
            guard values.isSymbolicLink != true,values.isDirectory==true,assets.resolvingSymlinksInPath().path==assets.path else{throw ImageImportError.unsafeAssets}
        }
        if manager.fileExists(atPath:assets.path){try verifyAssets()}
        else{try manager.createDirectory(at:assets,withIntermediateDirectories:false)}
        let originalStem=String(source.deletingPathExtension().lastPathComponent.prefix(80)),stem=originalStem.hasPrefix(".") ? "附件-"+originalStem:originalStem,ext=source.pathExtension.lowercased()
        for suffix in 1...1000{
            let name=stem+(suffix==1 ? "":"-\(suffix)")+(ext.isEmpty ? "":"."+ext),target=assets.appendingPathComponent(name)
            let reference="assets/"+encodeReference(name)
            do {
                if !manager.fileExists(atPath:target.path){
                    try data.write(to:target,options:.withoutOverwriting)
                    return (reference,name)
                }
            }catch{if !manager.fileExists(atPath:target.path){throw error}}
            if suffix==1,let onCollision {
                func canReuse()->Bool {
                    guard let values=try? target.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.isPackageKey]) else{return false}
                    return values.isRegularFile==true && values.isSymbolicLink != true && values.isPackage != true && manager.isReadableFile(atPath:target.path)
                }
                let choice=try onCollision(name,canReuse())
                try verifyAssets()
                switch choice {
                case .keepBoth:break
                case .reuse:guard canReuse() else{throw ImageImportError.changed};return (reference,name)
                case .cancel:throw ImageImportError.cancelled
                }
            }
        }
        throw CocoaError(.fileWriteFileExists)
    }
}
