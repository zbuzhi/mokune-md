import Foundation
struct RecoveryArchive {
    static func summary(_ drafts:[[String:Any]], fallbackDate:Date?) -> String {
        let formatter=DateFormatter()
        formatter.dateStyle = .short
        formatter.timeStyle = .short
        return drafts.map { draft in
            let title=(draft["name"] as? String ?? "恢复文稿.md").prefix(120)
            let path=(draft["path"] as? String).map{String($0.prefix(360))} ?? "尚未保存到文件"
            let modified=(draft["modified"] as? Double).flatMap{$0.isFinite ? Date(timeIntervalSince1970:$0) : nil} ?? fallbackDate
            let date=modified.map{formatter.string(from:$0)} ?? "时间未知"
            let excerpt=(draft["raw"] as? String ?? "").prefix(300)
                .split(whereSeparator:{$0.isWhitespace || $0 == "\u{FEFF}"})
                .joined(separator:" ").prefix(90)
            return "\(title)\n\(path) · \(date)\n\(excerpt.isEmpty ? "（空文稿）" : String(excerpt))"
        }.joined(separator:"\n\n")
    }
    struct Contents {
        var session:SessionArchive?
        var legacy=[[String:Any]]()
        var drafts:[[String:Any]] { session.map(RecoveryArchive.drafts) ?? legacy }
    }
    static func drafts(_ session:SessionArchive)->[[String:Any]] {
        session.tabs.filter{$0.dirty}.map { tab in
            var value:[String:Any]=["id":tab.id,"name":tab.name,"raw":String(decoding:tab.raw,as:UTF8.self)]
            if let path=tab.path{value["path"]=path}
            if let baseline=tab.baseline{value["baseline"]=baseline.base64EncodedString()}
            if let modified=tab.modified{value["modified"]=modified.timeIntervalSince1970}
            return value
        }
    }
    static func read(retrying: (Error) -> Bool, load: () throws -> Data) -> Contents? {
        while true {
            do { return try contents(load()) }
            catch let error as CocoaError where [.fileReadNoSuchFile,.fileNoSuchFile].contains(error.code) { return Contents() }
            catch { if !retrying(error) { return nil } }
        }
    }
    static func decode(_ data:Data)throws->[[String:Any]]{try contents(data).drafts}
    private static func contents(_ data:Data)throws->Contents{
        if let session=try? SessionArchive.decode(data){return Contents(session:session)}
        return try Contents(legacy:decodeLegacy(data))
    }
    private static func decodeLegacy(_ data:Data)throws->[[String:Any]]{
        guard let object=try JSONSerialization.jsonObject(with:data) as? [String:Any],object["documents"] is [[String:Any]] || object["raw"] is String else{throw FileStoreError.invalidEncoding}
        let entries=(object["documents"] as? [[String:Any]]) ?? (object["raw"] != nil ? [object]:[])
        return entries.prefix(30).compactMap{entry in
            var value=entry;let raw:String
            if let encoded=entry["rawBase64"] as? String,let bytes=Data(base64Encoded:encoded),let decoded=try? FileStore.decode(bytes){raw=decoded}
            else if var legacy=entry["raw"] as? String {
                if let encoded=entry["baseline"] as? String,let bytes=Data(base64Encoded:encoded),bytes.starts(with:[0xEF,0xBB,0xBF]),!legacy.hasPrefix("\u{FEFF}"){legacy="\u{FEFF}"+legacy}
                guard (try? FileStore.decode(Data(legacy.utf8))) != nil else{return nil};raw=legacy
            }else{return nil}
            value["raw"]=raw;return value
        }
    }
}
