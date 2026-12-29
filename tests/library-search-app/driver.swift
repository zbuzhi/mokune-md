setbuf(stdout,nil)
var qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:50_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{for _ in 0..<400{if try await qaJS(owner,script) as? Bool==true{return};await qaPause()};throw NSError(domain:"Library QA wait: "+script,code:1)}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
  let root=qaRoot.appendingPathComponent("library",isDirectory:true);try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
  for i in 0..<1005{try Data("# note \(i)\nneedle\n".utf8).write(to:root.appendingPathComponent("doc-\(i).md"))}
  let document=DocumentSession(id:"active");document.url=root.appendingPathComponent("000-active.md");document.baseline=Data("disk needle".utf8);try document.baseline!.write(to:document.url!);document.raw="\u{FEFF}# Title\r\n😀 "+String(repeating:"needle ",count:451)+"\r\n";document.dirty=true
  owner.documents=[document];owner.workspace=WorkspaceDirectory(root:root);owner.activateDocument(document)
  _ = try await qaJS(owner,"window.__responses=[];window.__progress=[];const original=window.mokune.receive;window.mokune.receive=p=>{if(p.type==='workspaceSearchResults')window.__responses.push(p);if(p.type==='workspaceSearchProgress')window.__progress.push(p);if(p.type==='workspace')window.__workspace=p;return original(p);};window.mokune.receive({type:'action',action:'workspaceSearch'});var q=document.querySelector('#workspace-search-input');q.value='needle';q.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelectorAll('.workspace-search-result').length===200")
  qaCheck((try await qaJS(owner,"window.__responses.at(-1).total") as? Int)==1006,"production index includes more than 1,000 direct children")
  qaCheck((try await qaJS(owner,"window.__responses.at(-1).items[0].column") as? Int)==4,"UTF-16 columns account for BOM and emoji in unsaved source")
  _ = try await qaJS(owner,"document.querySelector('[data-next]').click()")
  try await qaWait(owner,"document.querySelector('[data-page]').textContent==='第 2 页'&&document.querySelector('.workspace-search-results').getAttribute('aria-busy')==='false'")
  qaCheck((try await qaJS(owner,"window.__responses.at(-1).items[0].column") as? Int)==1404,"native same-line pagination resumes after the exact prior match")
  _ = try await qaJS(owner,"document.querySelector('.workspace-search-result').click()")
  try await qaWait(owner,"(()=>{const s=window.mokune.snapshot(),r=s.selection.ranges[0];return r.anchor===s.text.indexOf('needle')+1400&&r.head-r.anchor===6})()")
  qaCheck(try Data(contentsOf:document.url!)==document.baseline!,"paged match navigation selects dirty text without changing disk")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'workspaceSearch'});document.querySelector('[data-previous]').click();document.querySelector('[data-history]').click()")
  qaCheck((try await qaJS(owner,"document.querySelector('.search-history-restore strong').textContent") as? String)=="needle","successful match navigation records history through the real bridge")
  _ = try await qaJS(owner,"document.querySelector('[aria-label=\"关闭搜索历史\"]').click()")
  owner.searchWorkspace(["id":"qa-warm","clientID":"qa-warm","query":"not-found"])
  try await qaWait(owner,"window.__responses.some(p=>p.id==='qa-warm')")
  let reads=try await qaJS(owner,"window.__responses.find(p=>p.id==='qa-warm').diskReads") as! Int
  owner.searchWorkspace(["id":"qa-cache","clientID":"qa-cache","query":"not-found-again"])
  try await qaWait(owner,"window.__responses.some(p=>p.id==='qa-cache')")
  qaCheck((try await qaJS(owner,"window.__responses.find(p=>p.id==='qa-cache').diskReads") as? Int)==reads,"successive native queries reuse unchanged decoded file content")
  qaCheck((try await qaJS(owner,"window.__progress.some(p=>p.phase==='searching'&&p.total===1006)") as? Bool)==true,"native scanning sends bounded progress updates")
  // Keep the job queued until cancellation, even when all files are cached.
  owner.workspaceSearchQueue.isSuspended=true
  owner.searchWorkspace(["id":"qa-stop","clientID":"qa-stop","query":"needle"])
  owner.cancelWorkspaceSearch(["clientID":"qa-stop"])
  owner.workspaceSearchQueue.isSuspended=false
  try await qaWait(owner,"window.__responses.some(p=>p.id==='qa-stop')")
  qaCheck((try await qaJS(owner,"window.__responses.find(p=>p.id==='qa-stop').stopped===true&&window.__responses.find(p=>p.id==='qa-stop').hasMore===true") as? Bool)==true,"cancel is accepted before queued search work starts")
  owner.searchWorkspace(["id":"qa-stale","clientID":"qa-stale","query":"needle","sessionID":"unrelated"])
  try await qaWait(owner,"window.__responses.some(p=>p.id==='qa-stale')")
  qaCheck((try await qaJS(owner,"window.__responses.find(p=>p.id==='qa-stale').stale") as? Bool)==true,"unknown or outdated continuation is rejected")
  owner.publishWorkspace();try await qaWait(owner,"typeof window.__workspace?.workspaceID==='string'")
  let identity=try await qaJS(owner,"window.__workspace.workspaceID") as! String
  owner.setWorkspace(root)
  try await qaWait(owner,"window.__workspace.workspaceID==='\(identity)'&&window.__workspace.token==='\(owner.workspaceToken)'")
  qaCheck(identity.count==64,"history workspace identity survives native token renewal")
  try await qaWait(owner,"document.querySelector('.workspace-search-results').getAttribute('aria-busy')==='false'")
  let before=document.raw!;owner.watchWorkspace();try Data("brand-new-sentinel".utf8).write(to:root.appendingPathComponent("new.md"))
  _ = try await qaJS(owner,"var q=document.querySelector('#workspace-search-input');q.value='brand-new-sentinel';q.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelectorAll('.workspace-search-result').length===1&&document.querySelector('.workspace-search-group summary').textContent.includes('new.md')")
  qaCheck(document.raw==before&&document.dirty,"file watcher refresh finds newly created files while retaining the original draft")
  owner.workspaceWatcher=nil;owner.workspaceRefresh?.cancel();try? FileManager.default.removeItem(at:root)
  print("Native library search integration passed");exit(0)
 }catch{fputs("Native library search QA failed: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+120){fputs("Native library search QA timed out\n",stderr);exit(1)}
app.run()
