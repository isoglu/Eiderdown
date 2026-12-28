// Space bar in Finder: the same page the app prints, in a sandboxed extension.
import Cocoa
import Quartz

@objc(PreviewController) final class PreviewController: NSViewController, QLPreviewingController {
    private let page = Page("page", frame: NSRect(x: 0, y: 0, width: 860, height: 1000))
    override func loadView() { view = page.view }
    func preparePreviewOfFile(at url: URL) async throws {
        let h = try FileHandle(forReadingFrom: url), limit = 1_000_000
        var data = try h.read(upToCount: limit) ?? Data()
        if data.count == limit, let end = data.lastIndex(of: 10) { data = data[..<end] + Data("\n\n---\n\n*This preview shows the first 1 MB. Open the file to see all of it.*\n".utf8) }
        guard let (text, _) = decode(data) else { throw CocoaError(.fileReadUnknownStringEncoding) }
        page.answer = Page.beside(url.deletingLastPathComponent())
        try await page.call("await eider.show({text, dir, front: true, eider: own})", ["text": text, "own": url.pathExtension.lowercased() == "eider", "dir": url.deletingLastPathComponent().path])
    }
}
