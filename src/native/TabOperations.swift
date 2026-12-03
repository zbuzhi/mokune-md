import Foundation

enum TabOperations {
    static func pinnedFirst(_ documents:[DocumentSession])->[DocumentSession]{documents.filter{$0.pinned}+documents.filter{!$0.pinned}}
    static func reordered(_ documents:[DocumentSession],ids:[String])->[DocumentSession]?{
        guard ids.count==documents.count,Set(ids).count==ids.count,Set(ids)==Set(documents.map{$0.id}) else{return nil}
        let byID=Dictionary(uniqueKeysWithValues:documents.map{($0.id,$0)});return pinnedFirst(ids.compactMap{byID[$0]})
    }
    static func closing(_ documents:[DocumentSession],operation:String,target:String?,active:String)->[String]{
        let candidates:[DocumentSession]
        if operation=="all"{candidates=documents}
        else{guard let index=documents.firstIndex(where:{$0.id==target}) else{return []};if operation=="others"{candidates=documents.filter{$0.id != target}}else if operation=="right"{candidates=Array(documents.dropFirst(index+1))}else{return []}}
        let ids=candidates.filter{!$0.pinned}.map{$0.id};return ids.filter{$0 != active}+ids.filter{$0==active}
    }
}
