// Draws the title picture for the README on a quilt, which is what an eiderdown is, and the stage for docs/demo.webp:
// the quilt with an empty window. Usage, from the repo root:
//   swift docs/visuals.swift <folder> && cwebp -q 90 <folder>/hero.png -o docs/hero.webp
import AppKit

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
}

/// Padded diamonds, lit from the top left, with stitches along the seams.
func quilt(_ w: Int, _ h: Int, cell: Double, dark: Bool = false) -> CGImage {
    var px = [UInt8](repeating: 255, count: w * h * 4)
    let top = dark ? (28.0, 74.0, 90.0) : (62.0, 138.0, 152.0), low = dark ? (9.0, 28.0, 38.0) : (16.0, 58.0, 74.0)
    func puff(_ x: Double, _ y: Double) -> Double {
        let u = (x + y * 1.35) / cell, v = (x - y * 1.35) / cell
        return pow(abs(sin(.pi * u) * sin(.pi * v)), 0.42)
    }
    px.withUnsafeMutableBufferPointer { p in
        let base = p.baseAddress!
        DispatchQueue.concurrentPerform(iterations: h) { y in
            for x in 0..<w {
                let fx = Double(x), fy = Double(y), e = cell / 90
                let dx = puff(fx + e, fy) - puff(fx - e, fy), dy = puff(fx, fy + e) - puff(fx, fy - e)
                let light = max(-1, min(1, (-dx * 0.7 - dy) * 5)), t = (fx / Double(w) * 0.45 + fy / Double(h) * 0.75) / 1.2
                let u = (fx + fy * 1.35) / cell, v = (fx - fy * 1.35) / cell
                func stitch(_ across: Double, _ along: Double) -> Double {
                    let off = abs(across - across.rounded()) * cell, on = (along * 14).truncatingRemainder(dividingBy: 1)
                    return off < cell / 75 && abs(on) < 0.6 ? 1 : 0
                }
                let thread = max(stitch(u, v), stitch(v, u)) * (dark ? 0.16 : 0.26)
                func mix(_ a: Double, _ b: Double) -> UInt8 {
                    var c = a + (b - a) * t
                    c *= 0.74 + 0.30 * puff(fx, fy)
                    c += light * (dark ? 11 : 17)
                    c += (225 - c) * thread
                    return UInt8(max(0, min(255, c)))
                }
                let i = (y * w + x) * 4
                base[i] = mix(top.0, low.0); base[i + 1] = mix(top.1, low.1); base[i + 2] = mix(top.2, low.2)
            }
        }
    }
    return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: sRGB,
                   bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: CGDataProvider(data: Data(px) as CFData)!,
                   decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
}

/// Draws in points at 2x with a top-left origin, on the quilt.
func png(_ path: String, _ w: CGFloat, _ h: CGFloat, cell: Double, dark: Bool = false, _ draw: () -> Void) {
    let cg = CGContext(data: nil, width: Int(w * 2), height: Int(h * 2), bitsPerComponent: 8, bytesPerRow: 0, space: sRGB, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    cg.draw(quilt(Int(w * 2), Int(h * 2), cell: cell, dark: dark), in: CGRect(x: 0, y: 0, width: w * 2, height: h * 2))
    cg.scaleBy(x: 2, y: -2)
    cg.translateBy(x: 0, y: -h)
    NSGraphicsContext.current = NSGraphicsContext(cgContext: cg, flipped: true)
    draw()
    NSGraphicsContext.current = nil
    try! NSBitmapImageRep(cgImage: cg.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}
func shadow(_ blur: CGFloat, _ y: CGFloat, _ alpha: CGFloat) { let s = NSShadow(); s.shadowBlurRadius = blur; s.shadowOffset = NSSize(width: 0, height: -y); s.shadowColor = rgb(0x04141c, alpha); s.set() }
func text(_ s: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ weight: NSFont.Weight, _ color: NSColor, kern: CGFloat = 0) {
    NSAttributedString(string: s, attributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .kern: kern]).draw(at: NSPoint(x: x, y: y))
}

let out = CommandLine.arguments[1]
png("\(out)/hero.png", 1280, 640, cell: 420) {
    // the text side a little darker, so that it reads
    NSGradient(colors: [rgb(0x06202b, 0), rgb(0x06202b, 0.55)])!.draw(in: NSRect(x: 0, y: 0, width: 1280, height: 640), angle: 0)
    NSGraphicsContext.saveGraphicsState()
    shadow(60, 26, 0.55)
    let icon = NSImage(contentsOfFile: "res/icon.svg")!
    icon.draw(in: NSRect(x: 52, y: 88, width: 464, height: 464), from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    shadow(24, 6, 0.4)
    text("Eiderdown", 520, 158, 128, .bold, .white, kern: -4)
    text("Write in the finished page.", 528, 332, 44, .medium, .white, kern: -0.5)
    text("Your file stays plain text.", 528, 386, 44, .medium, .white, kern: -0.5)
    text("A Markdown editor for the Mac  ·  free and open source", 530, 468, 24, .regular, rgb(0xcfe5ea))
    NSGraphicsContext.restoreGraphicsState()
}

for dark in [false, true] {
    png("\(out)/stage\(dark ? "-dark" : "").png", 800, 540, cell: 300, dark: dark) {
        let r = NSRect(x: 34, y: 30, width: 732, height: 480), p = NSBezierPath(roundedRect: r, xRadius: 13, yRadius: 13)
        NSGraphicsContext.saveGraphicsState()
        shadow(34, 14, 0.5)
        (dark ? rgb(0x1c1c1e) : .white).setFill()
        p.fill()
        NSGraphicsContext.restoreGraphicsState()
        for (i, c) in [rgb(0xff5f57), rgb(0xfebc2e), rgb(0x28c840)].enumerated() { c.setFill(); NSBezierPath(ovalIn: NSRect(x: r.minX + 16 + CGFloat(i) * 20, y: r.minY + 14, width: 12, height: 12)).fill() }
        text("Sunday opening.md", r.minX + 92, r.minY + 11, 13, .semibold, dark ? rgb(0xa1a1a6) : rgb(0x6e6e73))
    }
}
