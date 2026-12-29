#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache output
SEARCH_QA_DIR=$(mktemp -d "$PWD/.build/search-app.XXXXXX")
trap 'rm -rf "$SEARCH_QA_DIR"' EXIT
python3 - "$SEARCH_QA_DIR" "${MOKUNE_QA_DRIVER:-tests/workspace-search-app/driver.swift}" <<'PY'
import pathlib,sys
out=pathlib.Path(sys.argv[1]);root=pathlib.Path.cwd()
s=(root/'src/native/main.swift').read_text()
s=s[:s.index('let app = NSApplication.shared')]
s=s.replace('UserDefaults.standard','UserDefaults(suiteName: "local.mokune.search-qa")!')
s=s.replace('FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Mokune/recovery.json")','URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1]).appendingPathComponent("recovery.json")')
s=s.replace('let config = WKWebViewConfiguration()','let config = WKWebViewConfiguration();config.websiteDataStore = .nonPersistent();config.userContentController.addUserScript(WKUserScript(source:"localStorage.setItem(\'mokune.settings\',JSON.stringify({autoSave:false}));",injectionTime:.atDocumentStart,forMainFrameOnly:true))')
s=s.replace('Bundle.main.resourceURL',f'Optional(URL(fileURLWithPath:{str(root / "dist")!r}))'.replace("'",'"'))
s=s.replace('NSApp.activate(ignoringOtherApps: true)','/* QA does not activate the user window. */')
a=s.index('            ready = true\n');b=s.index('        case "quitReady":',a)
s=s[:a]+'            ready=true;searchHarnessReady(self)\n'+s[b:]
s=s.replace('modalBusy=true;let response=alert.runModal();modalBusy=false','modalBusy=true;let response=qaCloseResponse;modalBusy=false')
driver=root/sys.argv[2]
if driver.parent.name=='interface-app':
 s=s.replace('    func send(_ payload: [String: Any]) {','    func send(_ payload: [String: Any]) {\n        if qaDropSaveReceipt,payload["type"] as? String=="saved" { qaDropSaveReceipt=false;return }\n        if qaHoldSaveError,payload["operation"] as? String=="save" { qaHeldSaveError=payload.merging(["tabID":document.id]){first,_ in first};return }',1)
 s=s.replace('try FileStore.atomicWrite(encoded, to: target, baseline: target == fileURL ? writeBaseline : nil)','if target.lastPathComponent == qaFullDiskTarget{throw NSError(domain:NSPOSIXErrorDomain,code:Int(ENOSPC))};if qaFailSave{throw CocoaError(.fileWriteNoPermission)};try FileStore.atomicWrite(encoded, to: target, baseline: target == fileURL ? writeBaseline : nil)')
s+='\n'+driver.read_text()
(out/'main.swift').write_text(s)
for source in (root/'src/native').glob('*.swift'):
 if source.name=='main.swift':continue
 content=source.read_text().replace('UserDefaults.standard','UserDefaults(suiteName: "local.mokune.search-qa")!').replace('Bundle.main.resourceURL',f'Optional(URL(fileURLWithPath:{str(root / "dist")!r}))'.replace("'",'"'))
 if driver.parent.name=='export-panel-app' and source.name=='ExportIntegration.swift':
  content=content.replace('let printed=operation.run()','let printed=qaInspectPrint(operation)')
  assert 'operation.run(' not in content and 'qaInspectPrint(operation)' in content
  content=content.replace('modalBusy=true;let response=panel.runModal();modalBusy=false','qaExportSaveMessage=panel.message;let response:NSApplication.ModalResponse = .OK')
  content=content.replace('let target=panel.url','let target=qaExportTarget')
  content=content.replace('modalBusy=true;let response=alert.runModal();modalBusy=false','qaExportClosePrompts+=1;let response=qaExportCloseChoice')
  content=content.replace('func copyExportPath(_ body:[String:Any],to pasteboard:NSPasteboard = .general)','func copyExportPath(_ body:[String:Any],to pasteboard:NSPasteboard = qaExportPasteboard)')
  content=content.replace('NSWorkspace.shared.activateFileViewerSelecting([url])','qaRevealedExport = url')
 if driver.parent.name=='interface-app' and source.name=='TabsIntegration.swift':
  content=content.replace('let response=alert.runModal()','let response=qaBatchSummary(alert)')
 if driver.parent.name=='interface-app' and source.name=='UtilityIntegration.swift':
  content=content.replace('func copyDocumentText(_ body:[String:Any],to pasteboard:NSPasteboard = .general)','func copyDocumentText(_ body:[String:Any],to pasteboard:NSPasteboard = qaDocumentPasteboard)')
  content=content.replace('func readPlainClipboard(_ body:[String:Any],from pasteboard:NSPasteboard = .general)','func readPlainClipboard(_ body:[String:Any],from pasteboard:NSPasteboard = qaDocumentPasteboard)')
 if driver.parent.name=='workspace-search-app' and source.name=='UtilityIntegration.swift':
  content=content.replace('func copyDocumentText(_ body:[String:Any],to pasteboard:NSPasteboard = .general)','func copyDocumentText(_ body:[String:Any],to pasteboard:NSPasteboard = qaSearchPasteboard)')
  content=content.replace('func copyWorkspacePath(_ body:[String:Any],to pasteboard:NSPasteboard = .general)','func copyWorkspacePath(_ body:[String:Any],to pasteboard:NSPasteboard = qaSearchPasteboard)')
 if driver.parent.name=='workspace-replacement-app' and source.name=='WorkspaceReplacementIntegration.swift':
  content=content.replace('column:$0.column)},directory:directory)','column:$0.column)},directory:directory,writer:qaReplacementWrite)')
 (out/source.name).write_text(content)
PY
SOURCES=()
for SOURCE in "$SEARCH_QA_DIR"/*.swift; do
  if [[ "$SOURCE" != "$SEARCH_QA_DIR/main.swift" ]]; then SOURCES+=("$SOURCE"); fi
done
swiftc -swift-version 5 -module-cache-path .build/module-cache -framework AppKit -framework WebKit -framework UniformTypeIdentifiers "${SOURCES[@]}" "$SEARCH_QA_DIR/main.swift" -o "$SEARCH_QA_DIR/search-qa"
"$SEARCH_QA_DIR/search-qa" "$SEARCH_QA_DIR"
