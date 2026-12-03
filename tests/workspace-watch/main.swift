import Foundation
let directory=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent(".build/watch-"+UUID().uuidString)
try FileManager.default.createDirectory(at:directory.appendingPathComponent("nested"),withIntermediateDirectories:true)
defer{try? FileManager.default.removeItem(at:directory)}
var observed=false,observedPaths=[String]()
let pathWatcher=WorkspaceWatcher(root:directory,pathsChanged:{paths in if let paths=paths{observedPaths+=paths}})
let watcher=WorkspaceWatcher(root:directory){observed=true}
guard watcher.active else{fatalError("FSEvents did not start")}
DispatchQueue.global().asyncAfter(deadline:.now()+0.5){try! Data("# external".utf8).write(to:directory.appendingPathComponent("nested/external.md"))}
let timeout=Date().addingTimeInterval(5)
while (!observed || !observedPaths.contains{$0.hasSuffix("/nested/external.md")})&&Date()<timeout{RunLoop.current.run(until:Date().addingTimeInterval(0.05))}
guard observed else{fatalError("nested external change not observed")}
guard pathWatcher.active,observedPaths.contains(where:{$0.hasSuffix("/nested/external.md")}) else{fatalError("file event paths were not delivered for incremental indexing")}
print("PASS: recursive FSEvents observes nested writes and delivers individual paths for incremental indexing")
