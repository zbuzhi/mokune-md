import Foundation
final class DocumentSession {
    let id:String
    var url:URL?,baseline:Data?,stamp:String?
    var missingSessionURL:URL?
    var recoveryModified:Date?
    var fileWriteRestricted=false
    var raw:String? {
        didSet { if raw?.utf8.elementsEqual(oldValue?.utf8 ?? "".utf8) != true || (raw == nil) != (oldValue == nil) {
                recoveryModified = raw == nil ? nil : Date()
            } }
    }
    var saveReceipt: [String: Any]?
    var revision=0,placeholder=false,pinned=false,isPreview=false
    var dirty=false { didSet { if dirty { isPreview=false } } }
    var name="未命名.md"
    var displayName:String{url?.lastPathComponent ?? name}
    var diskMergeSnapshot:DiskMergeSnapshot?
    var mergeAuthorization:(token:String,disk:Data)?
    var position:ReadingState?
    var restoreNotice:String?
    var imageToken=UUID().uuidString
    init(id:String=UUID().uuidString){self.id=id}
}
