import AppKit
import WebKit
import UniformTypeIdentifiers
import Carbon

final class LocalImageHandler: NSObject, WKURLSchemeHandler {
    var roots=[String:URL]()
    var workspaceRoot:URL?
    func scope(for root:URL)->URL{guard let scope=workspaceRoot,root.path==scope.path||root.path.hasPrefix(scope.path+"/") else{return root};return scope}
    var root: URL?
    var token = UUID().uuidString
    var active = Set<ObjectIdentifier>()
    var base: String { root == nil ? "" : "mokune-image://local/\(token)/" }
    func remember(){if let root=root{roots[token]=root}}
    func configure(_ document: URL?) {
        roots.removeValue(forKey:token);root = document?.deletingLastPathComponent(); token = UUID().uuidString;remember()
    }
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, let token=url.path.split(separator:"/").first.map(String.init),let root = roots[token],
              let reference = LocalImageResolver.reference(from: url, token: token),
              let image = LocalImageResolver.resolve(reference, root: root,allowedRoot:scope(for:root)), let mime = LocalImageResolver.formats[image.pathExtension.lowercased()] else {
            urlSchemeTask.didFailWithError(URLError(.noPermissionsToReadFile)); return
        }
        let id = ObjectIdentifier(urlSchemeTask); active.insert(id)
        DispatchQueue.global(qos: .userInitiated).async {
            let result: Result<Data, Error> = Result {
                let size = try image.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= 20 * 1024 * 1024 else { throw URLError(.dataLengthExceedsMaximum) }
                return try Data(contentsOf: image, options: [.mappedIfSafe])
            }
            DispatchQueue.main.async {
                guard self.active.remove(id) != nil else { return }
                switch result {
                case .success(let data):
                    urlSchemeTask.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: nil))
                    urlSchemeTask.didReceive(data); urlSchemeTask.didFinish()
                case .failure(let error): urlSchemeTask.didFailWithError(error)
                }
            }
        }
    }
    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) { active.remove(ObjectIdentifier(urlSchemeTask)) }
}

final class EditorWebView: WKWebView {
    var extendContextMenu: ((NSMenu) -> Void)?

    override func willOpenMenu(_ menu:NSMenu,with event:NSEvent) {
        super.willOpenMenu(menu,with:event)
        extendContextMenu?(menu)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSMenuItemValidation {
    var window: NSWindow!
    var webView: WKWebView!
    var hasMarkdownSelection=false
    var document:DocumentSession={let entry=DocumentSession();entry.placeholder=true;return entry}()
    lazy var documents:[DocumentSession]=[document]
    var closedDocuments=ClosedTabs()
    var batchSaves: (total:Int,saved:Int)?
    var pendingTabCloses=[String](),batchReturnTabID:String?
    var fileURL:URL?{get{document.url}set{document.url=newValue}}
    var originalData:Data?{get{document.baseline}set{document.baseline=newValue}}
    var diskStamp:String?{get{document.stamp}set{document.stamp=newValue}}
    var latestRevision:Int{get{document.revision}set{document.revision=newValue}}
    var dirty:Bool{get{document.dirty}set{document.dirty=newValue}}
    var inputComposing = false
    var editorPanelOpen = false
    var composing:Bool{get{inputComposing || editorPanelOpen}set{inputComposing=newValue}}
    var ready = false
    var allowClose = false
    var terminationPending = false
    var appUpdates: AppUpdates?
    var restoringSession=false
    var sessionWrite:DispatchWorkItem?
    let sessionIO=DispatchQueue(label:"dev.mokune.session-io",qos:.utility)
    var sessionActiveOverride:String?
    var pendingAction: (() -> Void)?
    var pendingOpen: URL?
    var modalBusy=false
    var deferredOpens=[URL]()
    var recentMenu:NSMenu?
    var untitledCounter=0
    var lastTrashed:(source:URL,trash:URL)?
    var navigationBack=[DocumentLocation](),navigationForward=[DocumentLocation]()
    var monitor: Timer?
    var shortcutHints: ShortcutHints?
    let images = LocalImageHandler()
    var exportJob:ExportJob?
    var deferredExportWrite:[String:Any]?
    var exportBusy:Bool{exportJob != nil}
    var lastExportURL: URL?
    let pdfRenderer = PDFRenderer()
    var exportReaders = [String:ExportAssetReader]()
    var workspace: WorkspaceDirectory?{didSet{images.workspaceRoot=workspace?.root}}
    var pendingWorkspaceMove:WorkspaceMovePlan?
    var pendingWorkspaceMoveID:String?
    var pendingWorkspaceReplacement:WorkspaceReplacement?
    var lastWorkspaceReplacement:WorkspaceReplacementUndo?
    var replacementProgress:Progress?
    var resourceScanID:String?,resourceImageToken:String?
    var resourceScanProgress:Progress?
    var pendingResources:(id:String,inventory:ResourceInventory,approved:Set<String>)?
    var resourceTrash=[(source:URL,trash:URL)]()
    var resourceTrashRoot:URL?
    var pendingResourceNavigation:(id:String?,path:String?,line:Int)?
    let workspaceSearchQueue:OperationQueue={let queue=OperationQueue();queue.maxConcurrentOperationCount=1;queue.qualityOfService = .userInitiated;return queue}()
    var shortcutStore:NativeShortcutStore?,shortcutEventMonitor:Any?
    static let lineEdits = [("selectWholeLines","选中整行"),("deleteWholeLines","删除整行"),("insertLineAbove","在上方插入空行"),("insertLineBelow","在下方插入空行"),("joinLines","合并行")]
    var shortcutRecording=false,shortcutEditorFocused=true
    var workspaceSearchTask:(id:String,clientID:String,progress:Progress)?
    var workspaceSearchRevision=0
    // Only touched on workspaceSearchQueue.
    var searchLibrary:WorkspaceSearchLibrary?,searchLibraryRevision = -1
    var searchPage:(session:WorkspaceSearchPageSession,signature:String,overrides:[String:String])?
    var workspaceIndexGeneration=0
    var workspaceIndexCache:(token:String,items:[[String:String]],truncated:Bool)?
    var workspaceToken = UUID().uuidString
    var workspaceTreeRevision = 0
    var workspaceWatcher:WorkspaceWatcher?
    var workspaceRefresh:DispatchWorkItem?
    var checkpoint:Int64=0
    var preserveUnreadRecovery = false
    let recoveryURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Mokune/recovery.json")

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(images, forURLScheme: "mokune-image")
        config.userContentController.add(self, name: "mokune")
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let editorWebView = EditorWebView(frame: .zero, configuration: config)
        editorWebView.extendContextMenu = { [weak self] menu in self?.extendEditorContextMenu(menu) }
        webView = editorWebView
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Mokune MD"
        window.minSize = NSSize(width: 880, height: 600)
        window.contentView = webView
        window.delegate = self
        shortcutHints = ShortcutHints(canShow: { [weak self] in
            guard let self = self else { return false }
            return self.ready && self.window.isKeyWindow && NSApp.isActive && !self.composing && !self.modalBusy && self.pendingAction == nil && self.window.attachedSheet == nil && NSApp.modalWindow == nil
        }, display: { [weak self] visible in self?.send(["type":"shortcutHints", "visible":visible]) })
        shortcutHints?.install()
        window.center()
        window.setFrameAutosaveName("Mokune.MainWindow")
        appUpdates = AppUpdates(owner: self)
        makeMenus();installKeybindings()
        guard let resources = Bundle.main.resourceURL else { fatalError("Missing application resources") }
        webView.loadFileURL(resources.appendingPathComponent("web/index.html"), allowingReadAccessTo: resources.appendingPathComponent("web"))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        monitor = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.checkExternalChange(); self?.updateInputSource() }
    }

    func makeMenus() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let app = NSMenu(); appItem.submenu = app
        item(app, "关于 Mokune MD", #selector(about), "");item(app,"设置…",#selector(showPreferences),",")
        appUpdates?.addMenuItems(to: app)
        app.addItem(.separator()); item(app, "退出 Mokune MD", #selector(quit), "q")
        let fileItem = NSMenuItem(); main.addItem(fileItem); let file = NSMenu(title: "文件"); fileItem.submenu = file
        item(file, "新建文稿", #selector(newDocument), "n")
        item(file, "打开…", #selector(openDocument), "o")
        item(file,"快速打开…",#selector(quickOpen),"o",[.command,.control])
        item(file,"恢复关闭的标签",#selector(reopenClosedTab),"t",[.command,.shift])
        item(file, "打开文件夹…", #selector(openFolder), "o", [.command, .shift])
        let recentItem=NSMenuItem(title:"最近文稿",action:nil,keyEquivalent:"");let recent=NSMenu(title:"最近文稿");recentItem.submenu=recent;recentMenu=recent;file.addItem(recentItem);refreshRecentMenu()
        item(file,"在 Finder 中显示",#selector(revealCurrentDocument),"")
        item(file,"版本历史…",#selector(showVersions),"")
        item(file,"图片与附件…",#selector(showResources),"")
        item(file,"插入附件…",#selector(insertAttachment),"")
        file.addItem(.separator()); item(file, "保存", #selector(saveDocument), "s")
        item(file, "另存为…", #selector(saveAsDocument), "s", [.command, .shift])
        file.addItem(.separator())
        item(file, "打印与导出…", #selector(showExport), "p")
        item(file, "导出 PDF…", #selector(exportPDF), "e", [.command, .shift])
        item(file, "导出 HTML…", #selector(exportHTML), "e", [.command, .option, .shift])
        file.addItem(.separator()); item(file, "关闭标签", #selector(closeWindow), "w")
        let editItem = NSMenuItem(); main.addItem(editItem); let edit = NSMenu(title: "编辑"); editItem.submenu = edit
        item(edit, "撤销", #selector(undoAction), "z"); item(edit, "重做", #selector(redoAction), "z", [.command, .shift]); edit.addItem(.separator())
        for (title, action, key) in [("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            let entry = NSMenuItem(title: title, action: Selector(action), keyEquivalent: key); edit.addItem(entry)
        }
        item(edit,"粘贴并匹配样式",#selector(pasteMatchingStyle),"v",[.command,.option,.shift])
        item(edit,"复制选区的 Markdown",#selector(copySelectionMarkdown),"")
        item(edit,"重新编号有序列表",#selector(renumberOrderedList),"")
        item(edit,"复制当前行",#selector(copyCurrentLine),"")
        item(edit,"复制所选行到上方",#selector(duplicateLinesUp),"")
        item(edit,"复制所选行到下方",#selector(duplicateLinesDown),"")
        item(edit,"上移所选行",#selector(moveSelectedLinesUp),"")
        item(edit,"下移所选行",#selector(moveSelectedLinesDown),"")
        let lineMenu = NSMenu(title: "行操作")
        let lineEntry = NSMenuItem(title: lineMenu.title, action: nil, keyEquivalent: "")
        edit.addItem(lineEntry)
        lineEntry.submenu = lineMenu
        for (id,title) in Self.lineEdits {
            let entry = NSMenuItem(title: title, action: #selector(performLineEdit(_:)), keyEquivalent: "")
            entry.representedObject = id
            entry.target = self
            lineMenu.addItem(entry)
        }
        edit.addItem(.separator()); item(edit,"跳转行列…",#selector(goTo),"l");item(edit, "查找与替换…", #selector(find), "f");item(edit,"全局查找（文件夹）…",#selector(workspaceSearch),"f",[.command,.shift])
        item(edit,"跨文件替换…",#selector(showWorkspaceReplace),"")
        let formatItem = NSMenuItem(); main.addItem(formatItem); let format = NSMenu(title: "格式"); formatItem.submenu = format
        if let url = Bundle.main.resourceURL?.appendingPathComponent("web/shortcuts.json"), let data = try? Data(contentsOf: url), let definitions = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            for definition in definitions {
                guard let title = definition["title"] as? String, let key = definition["key"] as? String, let name = definition["action"] as? String else { continue }
                var flags: NSEvent.ModifierFlags = []
                for flag in definition["modifiers"] as? [String] ?? [] {
                    if flag == "command" { flags.insert(.command) }; if flag == "shift" { flags.insert(.shift) }; if flag == "option" { flags.insert(.option) }
                }
                let entry = NSMenuItem(title: title, action: #selector(formatDocument(_:)), keyEquivalent: key)
                entry.target = self; entry.keyEquivalentModifierMask = flags; entry.representedObject = name; format.addItem(entry)
            }
        }
        item(format,"导入本地图片…",#selector(insertLocalImage),"i",[.command,.option]);format.addItem(.separator());item(format,"切换任务完成状态",#selector(toggleTask),"\r")
        let viewItem = NSMenuItem(); main.addItem(viewItem); let view = NSMenu(title: "显示"); viewItem.submenu = view
        item(view,"返回链接位置",#selector(goBack),"\u{F702}",[.command,.option])
        item(view,"前进链接位置",#selector(goForward),"\u{F703}",[.command,.option])
        item(view,"打开光标处的链接",#selector(openCursorLink),"\r",[.command,.option])
        item(view,"上一个标签",#selector(previousTab),"[",[.command,.shift]);item(view,"下一个标签",#selector(nextTab),"]",[.command,.shift])
        item(view,"只读阅读模式",#selector(toggleReading),"r",[.command,.shift])
        item(view,"文稿与选区统计…",#selector(documentStatistics),"")
        item(view,"命令面板…",#selector(showCommands),"p",[.command,.shift])
        item(view, "切换源码 / 即时预览", #selector(source), "/", [.command])
        item(view, "切换源码模式（兼容快捷键）", #selector(source), "m", [.command, .shift])
        item(view, "专注模式", #selector(focus), "f", [.command, .option, .shift])
        item(view, "放大界面", #selector(zoomIn), "=")
        item(view, "缩小界面", #selector(zoomOut), "-")
        item(view, "恢复实际大小", #selector(zoomReset), "0")
        item(view, "外观与主题", #selector(appearance), "")
        item(view, "切换侧栏", #selector(sidebar), "b", [.command, .shift])
        item(view, "展开本篇大纲", #selector(showOutline), "")
        let helpItem = NSMenuItem(); main.addItem(helpItem); let help = NSMenu(title: "帮助"); helpItem.submenu = help
        item(help,"操作指南与快捷键…",#selector(showHelp),"/",[.command,.shift]);help.addItem(.separator())
        item(help, "输入诊断…", #selector(inputDiagnostics), "")
        NSApp.mainMenu = main
    }
    func item(_ menu: NSMenu, _ title: String, _ action: Selector, _ key: String, _ modifiers: NSEvent.ModifierFlags = [.command]) {
        let entry = NSMenuItem(title: title, action: action, keyEquivalent: key); entry.target = self; entry.keyEquivalentModifierMask = modifiers; menu.addItem(entry)
    }
    @objc func about() {
        let version=Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "开发版"
        let alert = NSAlert(); alert.messageText = "Mokune MD"; alert.informativeText = "\(version) · 本地预览版\n安静的纸面，可靠的源文。\nMIT · 原创与开源适配主题\n\n当前为未公证的本机构建。"; alert.addButton(withTitle: "好"); alert.runModal()
    }
    @objc func quit() { window.performClose(nil) }
    @objc func closeWindow() { action("closeTab") }
    @objc func newDocument() {guard ready,!composing,!modalBusy,pendingAction==nil else{return};guard documents.count<30 else{error("最多同时打开 30 份文稿，请先关闭部分标签。");return};let entry=DocumentSession();repeat{untitledCounter+=1;entry.name="未命名 \(untitledCounter).md"}while documents.contains(where:{$0.displayName==entry.name});entry.raw="";documents.append(entry);activateDocument(entry)}
    @objc func openDocument() {
        guard ready,!composing else{return}
        let panel=NSOpenPanel();panel.allowedContentTypes=[.plainText,.text,UTType(filenameExtension:"md") ?? .text];panel.allowsMultipleSelection=true
        modalBusy=true;let response=panel.runModal();modalBusy=false
        if response == .OK {for url in panel.urls{open(url)}}
        drainDeferredOpens()
    }
    @objc func saveDocument() { action("save") }
    @objc func saveAsDocument() { action("saveAs") }
    @objc func showExport() { if !composing && !exportBusy { action("export") } }
    @objc func exportPDF() { if !composing && !exportBusy { action("exportPDF") } }
    @objc func exportHTML() { if !composing && !exportBusy { action("exportHTML") } }
    @objc func undoAction() { action("undo") }
    @objc func redoAction() { action("redo") }
    @objc func find() { action("find") }
    @objc func source() { action("source") }
    @objc func focus() { action("focus") }
    @objc func zoomIn() { action("zoomIn") }
    @objc func zoomOut() { action("zoomOut") }
    @objc func zoomReset() { action("zoomReset") }
    @objc func appearance() { action("appearance") }
    @objc func sidebar() { action("sidebar") }
    @objc func formatDocument(_ sender: NSMenuItem) { if !composing, let name = sender.representedObject as? String { send(["type":"action", "action":"format", "name":name]) } }
    @objc func performLineEdit(_ sender: NSMenuItem) {
        guard validateMenuItem(sender), let command = sender.representedObject as? String else { return }
        send(["type":"shortcutCommand","commandID":command])
    }
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(reopenClosedTab){return ready && !composing && !modalBusy && pendingAction==nil && !closedDocuments.items.isEmpty}
        if menuItem.action == #selector(openFolder) || menuItem.action == #selector(showOutline) { return ready && !composing }
        if menuItem.action == #selector(showExport) || menuItem.action == #selector(exportPDF) || menuItem.action == #selector(exportHTML) { return ready && !composing && !exportBusy }
        if editorPanelOpen && (menuItem.action == #selector(undoAction) || menuItem.action == #selector(redoAction)){return !inputComposing}
        if menuItem.action == #selector(performLineEdit(_:)) {
            return ready && shortcutEditorFocused && !inputComposing && !modalBusy &&
                ((menuItem.representedObject as? String) == "selectWholeLines" || document.position?.reading != true)
        }
        if menuItem.action == #selector(copySelectionMarkdown){return ready && !composing && !modalBusy && hasMarkdownSelection}
        if menuItem.action == #selector(pasteMatchingStyle){return ready && !inputComposing && !modalBusy}
        if menuItem.action == #selector(moveSelectedLinesUp) || menuItem.action == #selector(moveSelectedLinesDown) || menuItem.action == #selector(duplicateLinesUp) || menuItem.action == #selector(duplicateLinesDown) || menuItem.action == #selector(renumberOrderedList){
            return ready && !composing && !modalBusy && document.position?.reading != true
        }
        let editing: [Selector] = [#selector(undoAction), #selector(redoAction), #selector(formatDocument(_:)), #selector(source), #selector(find), #selector(copyCurrentLine)]
        if menuItem.action.map({ editing.contains($0) }) == true { return ready && !composing }
        return true
    }
    @objc func inputDiagnostics() {
        let active = NSApp.isActive, key = window.isKeyWindow
        let responder = String(describing: window.firstResponder.map { type(of: $0) })
        webView.evaluateJavaScript("window.mokune.diagnostics()") { result, _ in
            var info = result as? [String: Any] ?? [:]
            info["appActive"] = active; info["keyWindow"] = key; info["nativeResponder"] = responder
            let data = try? JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted, .sortedKeys])
            let alert = NSAlert(); alert.messageText = "输入诊断（不包含文稿正文）"
            alert.informativeText = data.flatMap { String(data: $0, encoding: .utf8) } ?? "未收到编辑器诊断。"
            alert.addButton(withTitle: "关闭"); alert.runModal()
            self.action("focusEditor")
        }
    }

    func send(_ payload: [String: Any]) {
        var payload=payload
        if ["load","saved","saveCancelled","conflict","error","relocated","fileWriteAccess"].contains(payload["type"] as? String ?? ""){if payload["tabID"]==nil{payload["tabID"]=document.id}}
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.fragmentsAllowed]), let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.mokune.receive(\(json))") { _, error in
            if let error = error { NSLog("Mokune bridge: %@", error.localizedDescription) }
        }
    }
    func action(_ name: String, extra: [String: Any] = [:]) {
        if name == "closeCancelled"{finishTabCloseBatch(cancelled:true)}
        if name == "closeCancelled", terminationPending { terminationPending=false;NSApp.reply(toApplicationShouldTerminate:false) }
        send(["type": "action", "action": name, "extra": extra]) }
    func updateInputSource() {
        guard ready, let source = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue() else { return }
        func property(_ key: CFString) -> String {
            guard let ptr = TISGetInputSourceProperty(source, key) else { return "" }
            return Unmanaged<CFString>.fromOpaque(ptr).takeUnretainedValue() as String
        }
        send(["type": "inputSource", "name": property(kTISPropertyLocalizedName), "id": property(kTISPropertyInputSourceID)])
    }
    func installedInputSources() -> [TISInputSource] {
        let filter = [kTISPropertyInputSourceIsSelectCapable as String: true, kTISPropertyInputSourceIsEnabled as String: true] as CFDictionary
        return TISCreateInputSourceList(filter, false).takeRetainedValue() as! [TISInputSource]
    }
    func inputProperty(_ source: TISInputSource, _ key: CFString) -> String {
        guard let ptr = TISGetInputSourceProperty(source, key) else { return "" }
        return Unmanaged<CFString>.fromOpaque(ptr).takeUnretainedValue() as String
    }
    func showInputSourceMenu() {
        let menu = NSMenu(title: "输入法")
        let current = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
        for source in installedInputSources() {
            let entry = NSMenuItem(title: inputProperty(source, kTISPropertyLocalizedName), action: #selector(selectInputSource(_:)), keyEquivalent: "")
            entry.target = self; entry.representedObject = inputProperty(source, kTISPropertyInputSourceID)
            entry.state = inputProperty(source, kTISPropertyInputSourceID) == inputProperty(current, kTISPropertyInputSourceID) ? .on : .off
            menu.addItem(entry)
        }
        menu.popUp(positioning: nil, at: NSPoint(x: max(100, webView.bounds.width - 380), y: 28), in: webView)
    }
    @objc func selectInputSource(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String, let source = installedInputSources().first(where: { inputProperty($0, kTISPropertyInputSourceID) == id }) else { return }
        if TISSelectInputSource(source) != noErr { error("无法切换输入法，请使用系统输入法菜单。"); return }
        updateInputSource()
        // Native pop-up tracking and the Web button temporarily own focus.
        // Restore the document only after menu tracking has finished.
        DispatchQueue.main.async {
            self.window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            self.action("focusEditor")
        }
    }
    func error(_ message:String,operation:String?=nil,revision:Int?=nil){var payload:[String:Any]=["type":"error","message":message];if let operation=operation{payload["operation"]=operation};if let revision=revision{payload["revision"]=revision};send(payload)}
    func load(raw: String, name: String, saved: Bool, recovered: Bool = false) {
        document.name=name;document.raw=raw;document.imageToken=images.token;latestRevision = 0; dirty = recovered; composing = false; window.isDocumentEdited = dirty; window.title = "\(name) — Mokune MD"
        document.fileWriteRestricted=fileURL.map(FileStore.isWriteRestricted) ?? false
        send(["type": "load", "fileWriteRestricted":document.fileWriteRestricted,"raw": raw, "name": name, "hasPath": saved, "recovered": recovered, "imageBase": images.base, "replace":true, "documentKey": fileURL?.standardizedFileURL.path ?? "", "folder": fileURL?.deletingLastPathComponent().lastPathComponent ?? "本地文稿"])
        adoptDocumentFolderIfNeeded(); publishWorkspace();publishTabs()
    }
    func drainDeferredOpens(){guard !modalBusy,pendingAction==nil,!allowClose,!composing else{return};let queued=deferredOpens;deferredOpens=[];for url in queued{open(url)}}
    func open(_ supplied: URL,replace:Bool=false,preview:Bool=false) {
        if modalBusy||editorPanelOpen||pendingAction != nil{if !preview{deferredOpens.append(supplied)};return}
        guard !composing else{return}
        let url=supplied.standardizedFileURL.resolvingSymlinksInPath()
        if !replace,let existing=documents.first(where:{$0.url==url}){
            let keep=existing.isPreview && !preview
            if keep{existing.isPreview=false;noteRecent(url)}
            if existing !== document{activateDocument(existing)}else if keep{publishTabs()}
            return
        }
        do {
            let data = try Data(contentsOf: url)
            let raw = try FileStore.decode(data)
            if !replace {
                if preview,let slot=documents.firstIndex(where:{$0.isPreview && !$0.dirty && !$0.pinned}){
                    let previous=documents[slot],entry=DocumentSession()
                    documents[slot]=entry;document=entry
                    images.roots.removeValue(forKey:previous.imageToken)
                    send(["type":"tabClosed","id":previous.id])
                }else if !(document.placeholder && !dirty){
                    guard documents.count<30 else{error("最多同时打开 30 份文稿。");return}
                    let entry=DocumentSession();documents.append(entry);document=entry
                }
                document.isPreview=preview
            }
            document.placeholder=false;fileURL = url;document.missingSessionURL=nil;document.restoreNotice=nil; images.configure(url); originalData = data; diskStamp = stamp(url); clearRecovery(); load(raw: raw, name: url.lastPathComponent, saved: true)
            if !document.isPreview{noteRecent(url)}
        } catch FileStoreError.invalidEncoding { self.error("此文件不是有效的 UTF-8 文本。为保护原文，没有自动转换编码。") }
        catch FileStoreError.tooLarge { self.error("此预览版暂支持 20 MB 以内的文本文件。") }
        catch { self.error("无法打开文稿：\(error.localizedDescription)") }
    }
    func guarded(_ operation: @escaping () -> Void) {
        guard !modalBusy,pendingAction==nil else{return}
        defer{drainDeferredOpens()}
        guard ready else { return }
        if !dirty { operation(); return }
        let alert = NSAlert(); alert.messageText = "要保存“\(document.displayName)”的更改吗？"; alert.informativeText = "你的编辑尚未全部保存。"; alert.addButton(withTitle: "保存"); alert.addButton(withTitle: "取消"); alert.addButton(withTitle: "不保存")
        modalBusy=true;let response=alert.runModal();modalBusy=false
        switch response {
        case .alertFirstButtonReturn: pendingAction = operation; action("save", extra: ["beforeAction": true])
        case .alertThirdButtonReturn: dirty=false;clearRecovery(); operation()
        default: sessionActiveOverride=nil;persistSession();action("closeCancelled")
        }
    }
    func save(raw: String, revision: Int, saveAs: Bool, beforeAction: Bool,mergeToken:String?=nil,requestID:String?=nil) {
        guard !modalBusy else{send(["type":"saveCancelled","revision":revision]);return}
        defer{drainDeferredOpens()}
        var destination = fileURL
        if saveAs || destination == nil {
            let panel = NSSavePanel(); panel.nameFieldStringValue = fileURL?.lastPathComponent ?? document.name; panel.allowedContentTypes = [UTType(filenameExtension: "md") ?? .plainText]; panel.canCreateDirectories = true
            modalBusy=true;let response=panel.runModal();modalBusy=false
            if response != .OK { pendingAction = nil;sessionActiveOverride=nil;persistSession();send(["type":"saveCancelled","revision":revision]);action("closeCancelled");return }; destination = panel.url
        }
        guard let target = destination else {send(["type":"saveCancelled","revision":revision]);return}
        if documents.contains(where:{$0 !== document && $0.url?.standardizedFileURL.resolvingSymlinksInPath()==target.standardizedFileURL.resolvingSymlinksInPath()}){pendingAction=nil;error("目标已在另一标签打开，请切换到该标签，或选择其他文件名。",operation:"save",revision:revision);action("closeCancelled");return}
        let encoded = Data(raw.utf8)
        let writeBaseline=(mergeToken != nil && document.mergeAuthorization?.token==mergeToken) ? document.mergeAuthorization!.disk:originalData
        let restricted=FileStore.isWriteRestricted(target)
        do {
            if restricted { throw CocoaError(.fileWriteNoPermission) }
            if target == fileURL,let baseline=writeBaseline,let disk=try? Data(contentsOf:target),disk==baseline,baseline != encoded { try versionStore.record(baseline,document:target) }
            try FileStore.atomicWrite(encoded, to: target, baseline: target == fileURL ? writeBaseline : nil)
            document.isPreview=false
            if fileURL != target { images.configure(target) }
            fileURL = target;document.missingSessionURL=nil;document.restoreNotice=nil;document.raw=raw;document.imageToken=images.token;originalData = encoded;document.mergeAuthorization=nil;document.diskMergeSnapshot=nil; diskStamp = stamp(target); dirty = latestRevision != revision; window.isDocumentEdited = dirty; window.title = "\(target.lastPathComponent) — Mokune MD"; if !dirty { clearRecovery() }
            var receipt: [String: Any] = ["type":"saved","tabID":document.id,"revision":revision,
                "name":target.lastPathComponent,"imageBase":images.base,"documentKey":target.standardizedFileURL.path]
            if let requestID { receipt["requestID"] = requestID }
            document.fileWriteRestricted=false
            document.saveReceipt = receipt
            send(receipt)
            adoptDocumentFolderIfNeeded(); publishWorkspace();noteRecent(target);publishTabs()
            if beforeAction, let next = pendingAction {
                if batchSaves != nil { batchSaves?.saved += 1 }
                pendingAction = nil; next()
            }
        } catch FileStoreError.conflict { pendingAction = nil; send(["type":"conflict","missing":isMissingDocument(target)]); saveRecovery(raw: raw);if beforeAction {action("closeCancelled")} }
        catch {
            pendingAction = nil
            if FileStore.isOutOfSpace(error) {
                let progress=batchSaves.map { "已保存 \($0.saved)/\($0.total) 份，批量关闭已停止。" } ?? ""
                self.error("磁盘空间不足，无法保存「\(document.displayName)」。\(progress)未保存的编辑仍保留。",operation:"save",revision:revision)
            } else if FileStore.isAccessDenied(error) {
                let originRestricted=target==fileURL && restricted
                if originRestricted { document.fileWriteRestricted=true }
                let message=restricted ? "文件或所在目录不可写。请检查权限，或另存到其他位置。当前编辑已保留。" :
                    "无法写入所选位置。当前编辑已保留，可恢复访问权限后重试，或另存到其他位置。"
                send(["type":"error","operation":"save","revision":revision,"accessDenied":true,
                      "writeRestricted":restricted,"originRestricted":originRestricted,"message":message])
            } else {
                self.error("保存失败，编辑仍然保留：\(error.localizedDescription)",operation:"save",revision:revision)
            }
            saveRecovery(raw:raw)
            if beforeAction {action("closeCancelled")}
        }
    }
    func stamp(_ url: URL) -> String? {
        guard let values = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey, .fileResourceIdentifierKey]) else { return nil }
        let readable=FileManager.default.isReadableFile(atPath:url.path)
        return "\(values.contentModificationDate?.timeIntervalSince1970 ?? 0):\(values.fileSize ?? -1):\(String(describing: values.fileResourceIdentifier)):\(readable)"
    }
    func isMissingDocument(_ url:URL)->Bool {
        do { _ = try FileManager.default.attributesOfItem(atPath:url.path);return false }
        catch let error as NSError {
            return error.domain==NSCocoaErrorDomain &&
                [CocoaError.fileNoSuchFile.rawValue,CocoaError.fileReadNoSuchFile.rawValue].contains(error.code)
        }
    }
    func checkExternalChange() {
        guard ready, let url = fileURL else { return }
        let restricted=FileStore.isWriteRestricted(url)
        if restricted != document.fileWriteRestricted {
            document.fileWriteRestricted=restricted
            send(["type":"fileWriteAccess","restricted":restricted])
        }
        let now = stamp(url)
        guard now != diskStamp else { return }
        diskStamp = now
        do {
            if try Data(contentsOf:url) != originalData { send(["type":"conflict","missing":false]) }
        } catch where FileStore.isAccessDenied(error) {
            send(["type":"error","operation":"access","revision":latestRevision,"accessDenied":true,
                  "message":"无法访问原文稿。可恢复访问权限后重试，或另存到其他位置。"])
        } catch {
            send(["type":"conflict","missing":isMissingDocument(url)])
        }
    }
    func locateMovedDocument(){
        guard !composing,!modalBusy,pendingAction==nil,let old=relocationOrigin() else { return }
        defer{drainDeferredOpens()}
        let owner=document
        let panel=NSOpenPanel()
        panel.title="定位原 Markdown 文稿"
        panel.message="请选择移动或改名后的文件。当前编辑会保留。"
        panel.directoryURL=old.deletingLastPathComponent()
        panel.canChooseDirectories=false
        panel.allowsMultipleSelection=false
        panel.allowedContentTypes=[.plainText,UTType(filenameExtension:"md") ?? .plainText]
        modalBusy=true
        let response=panel.runModal()
        modalBusy=false
        guard response == .OK,let url=panel.url,document===owner,relocationOrigin()==old else{return}
        reattachMovedDocument(url)
    }
    private func relocationOrigin()->URL? {
        if let missing=document.missingSessionURL { return missing }
        guard let url=fileURL,isMissingDocument(url) else{return nil}
        return url
    }
    @discardableResult func reattachMovedDocument(_ chosen:URL)->Bool {
        guard relocationOrigin() != nil else{return false}
        guard let baseline=originalData else{
            error("缺少可核对的原文件版本。仍可另存当前草稿。")
            return false
        }
        let url=chosen.standardizedFileURL.resolvingSymlinksInPath()
        guard !documents.contains(where:{$0 !== document && $0.url?.standardizedFileURL.resolvingSymlinksInPath()==url}),
              let candidate=try? Data(contentsOf:url,options:.mappedIfSafe),candidate==baseline else {
            error("所选文件已在其他标签打开，或内容与原文件不同。可重新选择，或另存当前编辑。")
            return false
        }
        let detached=document.missingSessionURL != nil
        fileURL=url
        document.missingSessionURL=nil
        document.restoreNotice=nil
        if detached {
            dirty=document.raw.map{Data($0.utf8) != baseline} ?? false
            window.isDocumentEdited=dirty
        }
        diskStamp=stamp(url)
        document.mergeAuthorization=nil
        document.diskMergeSnapshot=nil
        images.configure(url)
        document.imageToken=images.token
        window.title="\(url.lastPathComponent) — Mokune MD"
        document.fileWriteRestricted=FileStore.isWriteRestricted(url)
        send(["type":"relocated","documentKey":url.path,"name":url.lastPathComponent,
              "folder":url.deletingLastPathComponent().lastPathComponent,"imageBase":images.base,"resolvedMissing":true,
              "savedRaw":String(decoding:baseline,as:UTF8.self),"fileWriteRestricted":document.fileWriteRestricted])
        persistRecoveries()
        noteRecent(url)
        publishWorkspace()
        publishTabs()
        return true
    }
    func saveRecovery(raw:String){document.raw=raw;persistRecoveries()}
    func clearRecovery(){document.raw=nil;persistRecoveries()}
    func readRecovery() -> RecoveryArchive.Contents {
        let drafts=RecoveryArchive.read(retrying:{ error in
            let alert=NSAlert()
            alert.messageText="暂时无法读取草稿恢复档案"
            alert.informativeText="恢复档案会保留。你可以重试，或稍后重新打开应用再恢复。\n\(error.localizedDescription)"
            alert.addButton(withTitle:"重试")
            alert.addButton(withTitle:"稍后恢复")
            modalBusy=true
            defer{modalBusy=false}
            return alert.runModal() == .alertFirstButtonReturn
        },load:{try Data(contentsOf:recoveryURL)})
        preserveUnreadRecovery = drafts == nil
        return drafts ?? RecoveryArchive.Contents()
    }
    func recoverIfNeeded(_ drafts:[[String:Any]])->Bool {
        guard !drafts.isEmpty else{return false}
        let alert=NSAlert();alert.messageText="发现上次未保存的文稿";alert.informativeText="可恢复 \(drafts.count) 份文稿到独立标签。";alert.addButton(withTitle:"恢复文稿");alert.addButton(withTitle:"丢弃恢复副本")
        let scroll=NSScrollView(frame:NSRect(x:0,y:0,width:390,height:210))
        scroll.hasVerticalScroller=true
        scroll.borderType = .bezelBorder
        let preview=NSTextView(frame:NSRect(x:0,y:0,width:390,height:210))
        preview.isEditable=false
        preview.isVerticallyResizable=true
        preview.maxSize=NSSize(width:390,height:CGFloat.greatestFiniteMagnitude)
        preview.textContainer?.widthTracksTextView=true
        preview.textContainerInset=NSSize(width:8,height:8)
        preview.font=NSFont.systemFont(ofSize:12)
        preview.string=RecoveryArchive.summary(drafts,fallbackDate:try? recoveryURL.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate)
        scroll.documentView=preview
        alert.accessoryView=scroll
        modalBusy=true
        let response=alert.runModal()
        modalBusy=false
        defer{drainDeferredOpens()}
        guard response == .alertFirstButtonReturn else{
            // A newer empty checkpoint prevents an older backup from resurrecting
            // a draft after an explicit discard.
            let empty=DocumentSession()
            empty.placeholder=true
            document=empty;documents=[empty]
            persistRecoveries()
            return false
        }
        let recovered=drafts.prefix(30).compactMap { draft in
            (draft["raw"] as? String).map{makeRecoveredDocument(draft,raw:$0)}
        }
        guard let last=recovered.last else{return false}
        documents=recovered
        activateDocument(last)
        return true
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true, let body = message.body as? [String: Any], let command = body["command"] as? String else { return }
        if ["changed","clean","draft","syncTab"].contains(command),let id=body["tabID"] as? String,let target=documents.first(where:{$0.id==id}) {
            if command=="changed"{target.placeholder=false;target.dirty=true;target.revision=body["revision"] as? Int ?? target.revision}
            if command=="clean",body["revision"] as? Int==target.revision{target.dirty=false;target.raw=nil}
            if let position=body["position"] as? [String:Any]{target.position=ReadingState(position)}
            if command=="draft",let revision=body["revision"] as? Int,revision != target.revision{return}
            if command=="draft"||command=="syncTab"{if let raw=body["raw"] as? String{target.raw=raw};if command=="syncTab"{target.revision=body["revision"] as? Int ?? target.revision;target.dirty=body["dirty"] as? Bool ?? target.dirty}}
            if target === document{window.isDocumentEdited=target.dirty};if command != "changed"{persistRecoveries(inBackground:true)};publishTabs();return
        }
        if let id=body["tabID"] as? String,id != document.id,["save","saveAs","locateMovedDocument","composition","editingPanel","reload","versions","compareDisk","validateMerge","importLocalImage","importImageData","importAttachment","revealImage","resourceScan","resourceCleanup","resourceRestore","openDocumentLink","navigateHistory","copyTableText","copyDocumentText","readPlainClipboard"].contains(command){if ["save","saveAs"].contains(command){send(["type":"saveCancelled","tabID":id,"revision":body["revision"] as? Int ?? 0])};return}
        switch command {
        case "ready":
            ready = true
            send(["type":"pdfPreviewAvailable"])
            publishKeybindings()
            publishWindowActivity()
            restoreWorkspace()
            let restored=restorePreviousSession()
            if let url = pendingOpen {
                pendingOpen = nil
                open(url)
            }
            else if !restored,!resumeLastDocument() { document.placeholder=true;send(["type": "load", "name": "写作札记.md", "hasPath": false]);publishTabs();publishWorkspace() }
        case "quitReady": closeAllDocuments()
        case "quitDeferred": action("closeCancelled")
        case "switchTab": switchTab(body)
        case "closeTab": closeTab(body)
        case "reopenClosedTab": restoreClosedTab(body)
        case "keepPreviewTab": keepPreviewTab(body)
        case "reorderTabs": reorderTabs(body)
        case "setTabPinned": setTabPinned(body)
        case "closeTabs": closeTabs(body)
        case "revealCurrent": revealCurrentDocument()
        case "open": openDocument()
        case "new": newDocument()
        case "importTheme": importTheme()
        case "exportTheme": exportTheme(body)
        case "openFolder": openFolder()
        case "closeFolder": closeWorkspaceFolder(body)
        case "openDocumentLink": openDocumentLink(body)
        case "navigateHistory": navigateHistory(body)
        case "sessionPosition":
            if !composing,let id=body["tabID"] as? String,let entry=documents.first(where:{$0.id==id}),let position=body["position"] as? [String:Any]{entry.position=ReadingState(position);scheduleSession()}
        case "spellcheck": spellcheck(body)
        case "setKeybindings": setKeybindings(body)
        case "shortcutRecording": shortcutRecording=body["active"] as? Bool ?? false;shortcutHints?.cancel()
        case "shortcutContext":
            shortcutEditorFocused=body["editor"] as? Bool ?? false
            hasMarkdownSelection=shortcutEditorFocused && body["tabID"] as? String==document.id && body["markdown"] as? Bool==true
        case "preferences": UserDefaults.standard.set(body["resumeLastDocument"] as? Bool ?? true,forKey:"Mokune.ResumeLastDocument")
        case "compareDisk": compareDisk(body)
        case "validateMerge": validateMerge(body)
        case "versions": versionRequest(body)
        case "copyBeforeVersionRestore": copyBeforeVersionRestore(body)
        case "importImageData": importImageData(body)
        case "importLocalImage": importLocalImage(body)
        case "importAttachment": importAttachment(body)
        case "inspectLocalImage": inspectLocalImage(body)
        case "resourceScan": scanResources(body)
        case "resourceClassified": classifyResourceScan(body)
        case "resourceClose": closeResources()
        case "resourceReveal": revealResource(body)
        case "resourcePreview": previewResource(body)
        case "resourceNavigate": navigateResource(body)
        case "revealImage": revealImage(body)
        case "resourceCleanup": cleanupResources(body)
        case "resourceRestore": restoreResourceTrash(body)
        case "searchWorkspace": searchWorkspace(body)
        case "cancelWorkspaceSearch": cancelWorkspaceSearch(body)
        case "workspaceReplace": workspaceReplacement(body)
        case "copyTableText": copyTableText(body)
        case "copyDocumentText": copyDocumentText(body)
        case "copyWorkspacePath": copyWorkspacePath(body)
        case "readPlainClipboard": readPlainClipboard(body)
        case "queryWorkspaceFiles": queryWorkspaceFiles(body)
        case "readDirectory": readWorkspaceDirectory(body)
        case "workspaceMutation": mutateWorkspace(body)
        case "workspaceMoveCommit": commitWorkspaceMove(body)
        case "openWorkspaceFile": openWorkspaceFile(body)
        case "inputSourceMenu": showInputSourceMenu()
        case "interfaceZoom":
            if let scale = body["scale"] as? Double, scale.isFinite { webView.pageZoom = min(2, max(0.8, scale)) }
        case "exportStatus": beginExport(body)
        case "revealExport": revealExport()
        case "copyExportPath": copyExportPath(body)
        case "cancelExport": if let id=body["exportID"] as? String{cancelExport(id)}
        case "exportFailure": if let id=body["exportID"] as? String{exportFailed(body["message"] as? String ?? "导出未完成。",id:id)}
        case "exportImages": readExportImages(body)
        case "preparePDFPreview": preparePDFPreview(body)
        case "pdfPreviewPage":
            if let id=body["exportID"] as? String,let page=body["page"] as? Int{showPDFPage(id:id,page:page)}
        case "writeExport": writeExport(body)
        case "save", "saveAs":
            guard let raw = body["raw"] as? String, let revision = body["revision"] as? Int else { return }
            save(raw: raw, revision: revision, saveAs: command == "saveAs", beforeAction: body["beforeAction"] as? Bool ?? false,mergeToken:body["mergeToken"] as? String,requestID:body["requestID"] as? String)
        case "confirmSave":
            guard let tabID=body["tabID"] as? String, let requestID=body["requestID"] as? String,
                  let receipt=documents.first(where:{$0.id==tabID})?.saveReceipt,
                  receipt["requestID"] as? String==requestID else { return }
            send(receipt)
        case "changed": latestRevision = body["revision"] as? Int ?? latestRevision; dirty = true; window.isDocumentEdited = true
        case "clean": if body["revision"] as? Int == latestRevision { dirty = false; window.isDocumentEdited = false; clearRecovery() }
        case "editingPanel": editorPanelOpen = body["active"] as? Bool ?? false;if editorPanelOpen{shortcutHints?.cancel()}else{drainDeferredOpens();drainResourceNavigation()}
        case "composition": composing = body["active"] as? Bool ?? false;if composing{shortcutHints?.cancel()}
        case "draft": if dirty, let raw = body["raw"] as? String { saveRecovery(raw: raw) }
        case "locateMovedDocument": locateMovedDocument()
        case "reload":
            guard let url = fileURL else { return }
            let alert = NSAlert(); alert.messageText = "载入磁盘上的版本？"; alert.informativeText = "当前编辑将被磁盘内容替换。建议先另存你的版本。"; alert.addButton(withTitle: "取消"); alert.addButton(withTitle: "载入磁盘版本")
            if alert.runModal() == .alertSecondButtonReturn { open(url,replace:true) }
        case "theme":
            let dark = body["dark"] as? Bool ?? false; window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            if let hex = body["background"] as? String, let number = UInt32(hex.dropFirst(), radix: 16) { window.backgroundColor = NSColor(srgbRed: CGFloat((number >> 16) & 255)/255, green: CGFloat((number >> 8) & 255)/255, blue: CGFloat(number & 255)/255, alpha: 1) }
        default: break
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if url.isFileURL, let webRoot = Bundle.main.resourceURL?.appendingPathComponent("web").standardizedFileURL.path, url.standardizedFileURL.path.hasPrefix(webRoot + "/") { decisionHandler(.allow) }
        else { if navigationAction.navigationType == .linkActivated, ["https", "http", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }; decisionHandler(.cancel) }
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if !ready { return true }
        if allowClose { return true }
        if composing||modalBusy||pendingAction != nil{return false}
        guard confirmExportClose() else{return false}
        action("prepareQuit");return false
    }
    private func publishWindowActivity(_ active: Bool? = nil) {
        guard ready else { return }
        send(["type":"windowActivity", "active":active ?? (NSApp.isActive && window.isKeyWindow)])
    }
    func windowDidBecomeKey(_ notification: Notification) { publishWindowActivity() }
    func windowDidResignKey(_ notification: Notification) {
        shortcutHints?.cancel(reset: true)
        publishWindowActivity(false)
    }
    func applicationDidBecomeActive(_ notification: Notification) { publishWindowActivity() }
    func applicationWillResignActive(_ notification: Notification) {
        shortcutHints?.cancel(reset: true)
        publishWindowActivity(false)
    }
    func windowWillClose(_ notification: Notification) { shortcutHints?.cancel(reset: true); monitor?.invalidate(); NSApp.terminate(nil) }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if allowClose || !ready {return .terminateNow}
        if terminationPending {return .terminateLater}
        guard !composing,!modalBusy,pendingAction==nil,confirmExportClose() else{return .terminateCancel}
        terminationPending=true
        action("prepareQuit")
        return .terminateLater
    }
    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first else { return }
        if ready {for url in urls{open(url)}}else{pendingOpen=url}
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { window.makeKeyAndOrderFront(nil); return true }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
