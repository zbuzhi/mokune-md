import AppKit
struct ParseCase:Decodable{let value:String,accepted:Bool}
struct ValidCase:Decodable{let name:String,overrides:[String:JSONValue],commands:[String:String]}
struct InvalidCase:Decodable{let name:String,overrides:[String:JSONValue]}
struct Corpus:Decodable{let parses:[ParseCase],valid:[ValidCase],invalid:[InvalidCase]}
enum JSONValue:Decodable{
 case string(String),number(Double),bool(Bool),null
 init(from decoder:Decoder)throws{let container=try decoder.singleValueContainer();if container.decodeNil(){self = .null}else if let value=try? container.decode(String.self){self = .string(value)}else if let value=try? container.decode(Bool.self){self = .bool(value)}else{self = .number(try container.decode(Double.self))}}
 var any:Any{switch self{case .string(let value):return value;case .number(let value):return value;case .bool(let value):return value;case .null:return NSNull()}}
}
let resource=try JSONDecoder().decode(NativeShortcutResource.self,from:Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1])))
let corpus=try JSONDecoder().decode(Corpus.self,from:Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[2])))
var failures=[String](),passed=0
func check(_ condition:Bool,_ description:String){if condition{passed+=1}else{failures.append(description);fputs("FAIL: \(description)\n",stderr)}}
func values(_ value:[String:JSONValue])->[String:Any]{value.mapValues{$0.any}}
for entry in corpus.parses{check((NativeShortcutKey(entry.value) != nil)==entry.accepted,"native canonical syntax parity: \(entry.value.debugDescription)")}
for entry in corpus.valid{
 do{let store=try NativeShortcutStore(resource:resource,overrides:values(entry.overrides));check(store.commands==entry.commands,"resolved command parity: \(entry.name)")}
 catch{check(false,"valid override rejected: \(entry.name) — \(error.localizedDescription)")}
}
for entry in corpus.invalid{
 let store=try NativeShortcutStore(resource:resource,overrides:["statistics":"Mod-Alt-y"]),before=store.commands
 do{try store.update(values(entry.overrides));check(false,"invalid override accepted: \(entry.name)")}
 catch{check(true,"invalid override rejected: \(entry.name)")}
 check(store.commands==before,"failed update is atomic: \(entry.name)")
}
check(NativeShortcutKey("Mod--")?.equivalent=="-","literal minus key equivalent")
check(NativeShortcutKey("Mod-Alt-ArrowLeft")?.equivalent=="\u{F702}","arrow key equivalent")
check(NativeShortcutKey("Mod-Enter")?.equivalent=="\r","Return key equivalent")
check(NativeShortcutKey("Mod-F24")?.equivalent=="\u{F71B}","function key equivalent")
let aliases=try NativeShortcutStore(resource:resource,overrides:["source":NSNull()])
check(aliases.commands["Mod-Shift-m"]=="source"&&aliases.commands["Mod-/"]==nil,"disabled source retains its compatibility alias")
check(aliases.originalKeys.contains("Mod-/")&&aliases.originalKeys.contains("Mod-Alt-f"),"original key sink includes disabled defaults and compatibility aliases")
let migrated=NativeShortcutStore.migrateLegacyOverrides(["quickOpen":"Mod-p","format.bold":"Mod-Alt-y","statistics":"Mod-Control-o"])
let migrationStore=try NativeShortcutStore(resource:resource,overrides:migrated)
check(migrationStore.commands["Mod-p"]=="export" && migrationStore.commands["Mod-Control-o"]=="statistics" && migrationStore.commands["Mod-Alt-y"]=="format.bold","migration preserves unrelated custom keys and standard print ownership")
if failures.isEmpty{print("Native shortcut model parity passed: \(passed) checks")}
else{fputs("Native shortcut model parity failed: \(failures.count) failures, \(passed) passing checks\n",stderr);exit(1)}
