import AppKit

struct NativeShortcutDefinition:Decodable {let id:String,title:String,defaultBinding:String?,aliases:[String],locked:Bool}
struct NativeShortcutResource:Decodable {let definitions:[NativeShortcutDefinition],reservedBindings:[String]}
struct NativeShortcutKey {
    let binding:String,key:String,flags:NSEvent.ModifierFlags
    init?(_ value:String){
        guard value.count<=100 else{return nil};var rest=value,flags:NSEvent.ModifierFlags=[]
        for (prefix,flag) in [("Mod-",NSEvent.ModifierFlags.command),("Control-",.control),("Alt-",.option),("Shift-",.shift)]{if rest.hasPrefix(prefix){rest=String(rest.dropFirst(prefix.count));flags.insert(flag)}}
        let special=["Enter","Space","Tab","Backspace","Delete","Escape","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","PageUp","PageDown"]
        let scalar=rest.unicodeScalars.first
        guard flags.contains(.command),special.contains(rest)||(rest.unicodeScalars.count==1&&scalar != nil&&"abcdefghijklmnopqrstuvwxyz0123456789-=[]\\;',./`".unicodeScalars.contains(scalar!))||(rest.hasPrefix("F")&&(Int(rest.dropFirst()).map{(1...24).contains($0)&&rest=="F\($0)"} ?? false)) else{return nil}
        self.binding=value;self.key=rest;self.flags=flags
    }
    var equivalent:String {
        let special:[String:String]=["Enter":"\r","Space":" ","Tab":"\t","Backspace":"\u{8}","Delete":"\u{7f}","Escape":"\u{1b}","ArrowUp":"\u{F700}","ArrowDown":"\u{F701}","ArrowLeft":"\u{F702}","ArrowRight":"\u{F703}","Home":"\u{F729}","End":"\u{F72B}","PageUp":"\u{F72C}","PageDown":"\u{F72D}"]
        if let value=special[key]{return value};if key.hasPrefix("F"),let number=Int(key.dropFirst()),let scalar=UnicodeScalar(0xF704+number-1){return String(scalar)};return key
    }
}
final class NativeShortcutStore {
    let resource:NativeShortcutResource
    private(set) var overrides=[String:Any](),commands=[String:String](),originalKeys=Set<String>()
    init(resource:NativeShortcutResource,overrides:[String:Any]=[:])throws {self.resource=resource;for definition in resource.definitions{if let value=definition.defaultBinding{originalKeys.insert(value)};originalKeys.formUnion(definition.aliases)};try update(overrides)}
    static func migrateLegacyOverrides(_ incoming:[String:Any])->[String:Any]{
        var next=incoming
        for (id,value) in incoming where id != "export" && value as? String == "Mod-p" { next.removeValue(forKey:id) }
        if next["quickOpen"] == nil && next.contains(where:{$0.key != "quickOpen" && $0.value as? String == "Mod-Control-o"}) { next["quickOpen"]=NSNull() }
        return next
    }
    func update(_ incoming:[String:Any])throws {
        guard incoming.count<=resource.definitions.count else{throw failure("快捷键设置格式无效。")}
        let definitions=Dictionary(uniqueKeysWithValues:resource.definitions.map{($0.id,$0)});var safe=[String:Any](),keys=[String:String]()
        for (id,value) in incoming {
            guard let definition=definitions[id],value is NSNull || value is String else{throw failure("快捷键设置包含未知操作或无效组合键。")}
            let binding=value as? String
            guard !definition.locked||binding==definition.defaultBinding else{throw failure("「\(definition.title)」的快捷键固定保留。")}
            if let binding=binding {
                guard let parsed=NativeShortcutKey(binding) else{throw failure("请使用包含 ⌘ 的有效组合键。")}
                let protected=resource.reservedBindings.contains(binding)||["Space","Tab","Escape","Backspace","Delete","Home","End","PageUp","PageDown"].contains(parsed.key)||(parsed.key.hasPrefix("Arrow") && !parsed.flags.contains(.option))
                guard !protected||binding==definition.defaultBinding||definition.aliases.contains(binding) else{throw failure("组合键保留给系统、输入法或编辑操作。")}
            }
            if binding != definition.defaultBinding{safe[id]=binding.map{$0 as Any} ?? NSNull()}
        }
        for definition in resource.definitions {
            let primary=safe.keys.contains(definition.id) ? safe[definition.id] as? String:definition.defaultBinding
            for binding in Set(([primary].compactMap{$0})+definition.aliases){
                if let owner=keys[binding],owner != definition.id{throw failure("与「\(definitions[owner]?.title ?? owner)」的快捷键冲突。")};keys[binding]=definition.id
            }
        }
        overrides=safe;commands=keys
    }
    func primary(_ definition:NativeShortcutDefinition)->String?{overrides.keys.contains(definition.id) ? overrides[definition.id] as? String:definition.defaultBinding}
    private func failure(_ text:String)->NSError{NSError(domain:"Mokune.Keybindings",code:1,userInfo:[NSLocalizedDescriptionKey:text])}
}

extension AppDelegate {
    func installKeybindings(){
        guard let url=Bundle.main.resourceURL?.appendingPathComponent("web/keybindings.json"),let data=try? Data(contentsOf:url),let resource=try? JSONDecoder().decode(NativeShortcutResource.self,from:data) else{return}
        let stored=UserDefaults.standard.data(forKey:"Mokune.Keybindings").flatMap{try? JSONSerialization.jsonObject(with:$0) as? [String:Any]} ?? [:]
        // The previous default Cmd-P belonged to quick-open. Migrate only that
        // obsolete override, retaining unrelated user customizations.
        let version=UserDefaults.standard.integer(forKey:"Mokune.KeybindingsVersion")
        let needsMigration=version<3
        var migrated=version<2 ? NativeShortcutStore.migrateLegacyOverrides(stored):stored
        if needsMigration {
            let zoomKeys=Set(["Mod-=","Mod-Shift-=","Mod--","Mod-0"])
            migrated=migrated.filter{!zoomKeys.contains($0.value as? String ?? "")}
        }
        shortcutStore=(try? NativeShortcutStore(resource:resource,overrides:migrated)) ?? (try? NativeShortcutStore(resource:resource))
        if needsMigration,let store=shortcutStore,let data=try? JSONSerialization.data(withJSONObject:store.overrides){UserDefaults.standard.set(data,forKey:"Mokune.Keybindings");UserDefaults.standard.set(3,forKey:"Mokune.KeybindingsVersion")}
        updateShortcutMenus()
        if shortcutEventMonitor==nil{shortcutEventMonitor=NSEvent.addLocalMonitorForEvents(matching:.keyDown){[weak self] event in guard let self=self else{return event};return self.handleShortcutEvent(event)}}
    }
    func publishKeybindings(){send(["type":"keybindingsState","overrides":shortcutStore?.overrides ?? [:]])}
    func setKeybindings(_ body:[String:Any]){
        guard let id=body["id"] as? String else{return}
        do{guard !inputComposing,let store=shortcutStore,let overrides=body["overrides"] as? [String:Any] else{throw NSError(domain:"Mokune.Keybindings",code:1,userInfo:[NSLocalizedDescriptionKey:"快捷键定义尚未就绪，或候选输入尚未完成。"])};try store.update(overrides);let data=try JSONSerialization.data(withJSONObject:store.overrides);UserDefaults.standard.set(data,forKey:"Mokune.Keybindings");updateShortcutMenus();send(["type":"keybindingsResult","id":id,"overrides":store.overrides])}
        catch{send(["type":"keybindingsResult","id":id,"error":error.localizedDescription])}
    }
    func updateShortcutMenus(){
        guard let store=shortcutStore else{return}
        let ids=["copySelectionMarkdown:":"copySelectionMarkdown","renumberOrderedList:":"renumberOrderedList","pasteMatchingStyle:":"pasteMatchingStyle","copyCurrentLine:":"copyCurrentLine","duplicateLinesUp:":"duplicateLinesUp","duplicateLinesDown:":"duplicateLinesDown","moveSelectedLinesUp:":"moveSelectedLinesUp","moveSelectedLinesDown:":"moveSelectedLinesDown","newDocument:":"new","openDocument:":"open","quickOpen:":"quickOpen","reopenClosedTab:":"reopen","openFolder:":"openFolder","revealCurrentDocument:":"reveal","showVersions:":"versions","showResources:":"resources","insertAttachment:":"attachment","saveDocument:":"save","saveAsDocument:":"saveAs","showExport:":"export","exportPDF:":"exportPDF","exportHTML:":"exportHTML","closeWindow:":"closeTab","undoAction:":"undo","redoAction:":"redo","goTo:":"goTo","find:":"find","workspaceSearch:":"workspaceSearch","showWorkspaceReplace:":"workspaceReplace","insertLocalImage:":"imageImport","toggleTask:":"toggleTask","goBack:":"back","goForward:":"forward","openCursorLink:":"openLink","previousTab:":"previousTab","nextTab:":"nextTab","toggleReading:":"reading","documentStatistics:":"statistics","showCommands:":"commands","source:":"source","focus:":"focus","appearance:":"appearance","zoomIn:":"zoomIn","zoomOut:":"zoomOut","zoomReset:":"zoomReset","sidebar:":"sidebar","showOutline:":"outline","showHelp:":"help","showPreferences:":"preferences"]
        func visit(_ menu:NSMenu) {
            for item in menu.items {
                if let child=item.submenu { visit(child) }
                guard let action=item.action else { continue }
                let id:String?
                switch action {
                case #selector(performLineEdit(_:)): id=item.representedObject as? String
                case #selector(formatDocument(_:)): id=(item.representedObject as? String).map{"format."+$0}
                default:
                    let selector=NSStringFromSelector(action)
                    id=ids[selector.hasSuffix(":") ? selector : selector+":"]
                }
                guard let id=id,let definition=store.resource.definitions.first(where:{$0.id==id}) else { continue }
                if id=="source" && item.title.contains("兼容"){continue}
                if let binding=store.primary(definition),let key=NativeShortcutKey(binding) {
                    item.keyEquivalent=key.equivalent
                    item.keyEquivalentModifierMask=key.flags
                } else {
                    item.keyEquivalent=""
                    item.keyEquivalentModifierMask=[]
                }
            }
        }
        if let menu=NSApp.mainMenu{visit(menu)}
    }
    func handleShortcutEvent(_ event:NSEvent)->NSEvent? {
        guard event.type == .keyDown,event.windowNumber==window.windowNumber else{return event}
        let payload=shortcutEventPayload(event)
        if shortcutRecording{send(["type":"shortcutCapture","event":payload]);return nil}
        guard let store=shortcutStore,let binding=payload["binding"] as? String else{return event}
        if let id=store.commands[binding]{
            if Self.lineEdits.contains(where: { $0.0 == id }) && (!shortcutEditorFocused || inputComposing || modalBusy){return event}
            if ready && !inputComposing && !modalBusy{send(["type":"shortcutCommand","commandID":id])};return nil}
        if shortcutEditorFocused&&store.originalKeys.contains(binding){return nil};return event
    }
    func shortcutEventPayload(_ event:NSEvent)->[String:Any]{
        let codes:[UInt16:String]=[0:"KeyA",1:"KeyS",2:"KeyD",3:"KeyF",4:"KeyH",5:"KeyG",6:"KeyZ",7:"KeyX",8:"KeyC",9:"KeyV",11:"KeyB",12:"KeyQ",13:"KeyW",14:"KeyE",15:"KeyR",16:"KeyY",17:"KeyT",18:"Digit1",19:"Digit2",20:"Digit3",21:"Digit4",22:"Digit6",23:"Digit5",24:"Equal",25:"Digit9",26:"Digit7",27:"Minus",28:"Digit8",29:"Digit0",30:"BracketRight",31:"KeyO",32:"KeyU",33:"BracketLeft",34:"KeyI",35:"KeyP",36:"Enter",37:"KeyL",38:"KeyJ",39:"Quote",40:"KeyK",41:"Semicolon",42:"Backslash",43:"Comma",44:"Slash",45:"KeyN",46:"KeyM",47:"Period",48:"Tab",49:"Space",50:"Backquote",51:"Backspace",53:"Escape",123:"ArrowLeft",124:"ArrowRight",125:"ArrowDown",126:"ArrowUp"]
        let special:[String:String]=["\r":"Enter","\t":"Tab"," ":"Space","\u{8}":"Backspace","\u{7f}":"Backspace","\u{1b}":"Escape","\u{F700}":"ArrowUp","\u{F701}":"ArrowDown","\u{F702}":"ArrowLeft","\u{F703}":"ArrowRight","\u{F729}":"Home","\u{F72B}":"End","\u{F72C}":"PageUp","\u{F72D}":"PageDown","\u{F728}":"Delete"]
        let code=codes[event.keyCode],raw=(event.charactersIgnoringModifiers ?? "").lowercased();var key=special[raw] ?? raw
        let shifted:[String:String]=["?":"/","<":",",">":".",":":";","\"":"'","{":"[","}":"]","|":"\\","_":"-","+":"=","~":"`","!":"1","@":"2","#":"3","$":"4","%":"5","^":"6","&":"7","*":"8","(":"9",")":"0"]
        if raw.unicodeScalars.count==1,let scalar=raw.unicodeScalars.first,(0xF704...0xF71B).contains(Int(scalar.value)){key="F\(Int(scalar.value)-0xF704+1)"}
        key=shifted[key] ?? key
        if event.modifierFlags.contains(.option)||shifted[raw] != nil,let code=code {
            let bases=["Minus":"-","Equal":"=","BracketLeft":"[","BracketRight":"]","Backslash":"\\","Semicolon":";","Quote":"'","Comma":",","Period":".","Slash":"/","Backquote":"`"]
            if code.hasPrefix("Key"){key=String(code.dropFirst(3)).lowercased()}else if code.hasPrefix("Digit"){key=String(code.dropFirst(5))}else if let base=bases[code]{key=base}
        }
        let flags=event.modifierFlags;var payload:[String:Any]=["key":key,"code":code ?? key,"metaKey":flags.contains(.command),"ctrlKey":flags.contains(.control),"altKey":flags.contains(.option),"shiftKey":flags.contains(.shift)]
        let binding=([flags.contains(.command) ? "Mod":nil,flags.contains(.control) ? "Control":nil,flags.contains(.option) ? "Alt":nil,flags.contains(.shift) ? "Shift":nil].compactMap{$0}+[key]).joined(separator:"-")
        if NativeShortcutKey(binding) != nil{payload["binding"]=binding};return payload
    }
}
