import Foundation
import CoreServices

// FSEvents watches descendants without recursively enumerating the workspace.
final class WorkspaceWatcher {
    private var stream:FSEventStreamRef?
    let pathsChanged:([String]?)->Void
    convenience init(root:URL,changed:@escaping ()->Void){self.init(root:root,pathsChanged:{_ in changed()})}
    init(root:URL,pathsChanged:@escaping ([String]?)->Void) {
        self.pathsChanged=pathsChanged
        var context=FSEventStreamContext(version:0,info:Unmanaged.passUnretained(self).toOpaque(),retain:nil,release:nil,copyDescription:nil)
        let callback:FSEventStreamCallback={ _,info,count,paths,flags,_ in
            guard let info=info else{return}
            let owner=Unmanaged<WorkspaceWatcher>.fromOpaque(info).takeUnretainedValue()
            let lost=FSEventStreamEventFlags(kFSEventStreamEventFlagMustScanSubDirs|kFSEventStreamEventFlagUserDropped|kFSEventStreamEventFlagKernelDropped|kFSEventStreamEventFlagRootChanged|kFSEventStreamEventFlagEventIdsWrapped)
            let full=(0..<count).contains{flags[$0]&lost != 0}
            owner.pathsChanged(full ? nil:unsafeBitCast(paths,to:NSArray.self) as? [String])
        }
        stream=FSEventStreamCreate(nil,callback,&context,[root.path] as CFArray,FSEventStreamEventId(kFSEventStreamEventIdSinceNow),0.25,FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents|kFSEventStreamCreateFlagWatchRoot|kFSEventStreamCreateFlagUseCFTypes))
        if let stream=stream {FSEventStreamSetDispatchQueue(stream,DispatchQueue.main);if !FSEventStreamStart(stream){FSEventStreamInvalidate(stream);FSEventStreamRelease(stream);self.stream=nil}}
    }
    var active:Bool {stream != nil}
    deinit {if let stream=stream{FSEventStreamStop(stream);FSEventStreamInvalidate(stream);FSEventStreamRelease(stream)}}
}
