import Foundation

enum FileStoreError: Error { case invalidEncoding, tooLarge, conflict }

enum FileStore {
    static func validateTextStorage(_ data: Data) throws {
        guard data.count <= 20 * 1024 * 1024 else { throw FileStoreError.tooLarge }
        guard !data.contains(0) else { throw FileStoreError.invalidEncoding }
    }

    static func decode(_ data: Data) throws -> String {
        try validateTextStorage(data)
        // Foundation's String(data:encoding:) silently consumes a UTF-8 BOM.
        // Validate strictly first, then decode the bytes with the BOM intact.
        guard String(data: data, encoding: .utf8) != nil else { throw FileStoreError.invalidEncoding }
        return String(decoding: data, as: UTF8.self)
    }

    static func isOutOfSpace(_ error: Error) -> Bool {
        let failure = error as NSError
        if failure.domain == NSCocoaErrorDomain && failure.code == CocoaError.fileWriteOutOfSpace.rawValue { return true }
        if failure.domain == NSPOSIXErrorDomain && failure.code == Int(ENOSPC) { return true }
        return (failure.userInfo[NSUnderlyingErrorKey] as? Error).map(isOutOfSpace) ?? false
    }

    static func isAccessDenied(_ error: Error) -> Bool {
        let failure = error as NSError
        if failure.domain == NSCocoaErrorDomain &&
            [CocoaError.fileReadNoPermission.rawValue,CocoaError.fileWriteNoPermission.rawValue,
             CocoaError.fileWriteVolumeReadOnly.rawValue].contains(failure.code) { return true }
        if failure.domain == NSPOSIXErrorDomain && [Int(EACCES),Int(EPERM),Int(EROFS)].contains(failure.code) { return true }
        return (failure.userInfo[NSUnderlyingErrorKey] as? Error).map(isAccessDenied) ?? false
    }

    static func isWriteRestricted(_ url:URL)->Bool {
        let manager=FileManager.default
        guard manager.fileExists(atPath:url.path) else{return false}
        if !manager.isWritableFile(atPath:url.path) ||
           !manager.isWritableFile(atPath:url.deletingLastPathComponent().path) {return true}
        return (try? manager.attributesOfItem(atPath:url.path)[.immutable] as? Bool)==true
    }

    static func atomicWrite(_ data: Data, to target: URL, baseline: Data?) throws {
        var writeError: Error?
        var coordinationError: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: target, options: .forReplacing, error: &coordinationError) { url in
            do {
                if let baseline = baseline {
                    let disk: Data
                    do { disk = try Data(contentsOf: url) }
                    catch where isAccessDenied(error) { throw error }
                    catch { throw FileStoreError.conflict }
                    guard disk == baseline else { throw FileStoreError.conflict }
                }
                try data.write(to: url, options: [.atomic])
            } catch { writeError = error }
        }
        if let failure = coordinationError { throw failure }
        if let failure = writeError { throw failure }
    }
}

enum ImageReadIssue:String,Error { case missing,restricted,unsupported,unreadable,oversized }
enum LocalImageResolver {
    static func reference(from url: URL, token: String) -> String? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "mokune-image", parts.host == "local", parts.path == "/\(token)/" else { return nil }
        return parts.queryItems?.first(where: { $0.name == "path" })?.value
    }
    static let formats: [String: String] = ["png":"image/png", "jpg":"image/jpeg", "jpeg":"image/jpeg", "gif":"image/gif", "webp":"image/webp", "avif":"image/avif", "svg":"image/svg+xml", "heic":"image/heic"]
    static func resolve(_ reference: String, root: URL,allowedRoot:URL?=nil) -> URL? {
        try? lookup(reference,root:root,allowedRoot:allowedRoot).get()
    }
    static func lookup(_ reference:String,root:URL,allowedRoot:URL?=nil)->Result<URL,ImageReadIssue> {
        let decoded = reference.removingPercentEncoding ?? reference
        guard !decoded.contains("\0"),!decoded.hasPrefix("//") else{return .failure(.unsupported)}
        let candidate: URL
        if reference.lowercased().hasPrefix("file:") {
            guard let file=URL(string:reference),file.isFileURL,file.host==nil || file.host=="" || file.host=="localhost" else{return .failure(.unsupported)}
            candidate = file
        } else {
            guard !decoded.contains("://"),!decoded.hasPrefix("data:") else{return .failure(.unsupported)}
            candidate = URL(fileURLWithPath: decoded, relativeTo: URL(fileURLWithPath:root.path,isDirectory:true))
        }
        let documentRoot=root.standardizedFileURL.resolvingSymlinksInPath()
        let allowed=(allowedRoot ?? root).standardizedFileURL.resolvingSymlinksInPath()
        let prefix=allowed.path=="/" ? "/":allowed.path+"/"
        guard documentRoot.path==allowed.path||documentRoot.path.hasPrefix(prefix) else{return .failure(.restricted)}
        let resolved=candidate.standardizedFileURL.resolvingSymlinksInPath()
        guard resolved.path.hasPrefix(prefix),resolved.path != allowed.path else{return .failure(.restricted)}
        do {
            let values=try resolved.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
            guard values.isRegularFile==true,formats[resolved.pathExtension.lowercased()] != nil else{return .failure(.unsupported)}
            guard FileManager.default.isReadableFile(atPath:resolved.path) else{return .failure(.restricted)}
            guard (values.fileSize ?? 0)<=20*1024*1024 else{return .failure(.oversized)}
            return .success(resolved)
        }catch{
            if FileStore.isAccessDenied(error){return .failure(.restricted)}
            let ns=error as NSError
            if ns.domain==NSCocoaErrorDomain,[CocoaError.fileNoSuchFile.rawValue,CocoaError.fileReadNoSuchFile.rawValue].contains(ns.code){return .failure(.missing)}
            return .failure(.unreadable)
        }
    }
}
