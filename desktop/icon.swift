// Draws the 1024px app icon: a glass tile with candlesticks and a rising line.
import Cocoa
let S: CGFloat = 1024
let img = NSImage(size: NSSize(width: S, height: S))
img.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext
let inset: CGFloat = 92, r: CGFloat = 190
let tile = CGRect(x: inset, y: inset, width: S - 2 * inset, height: S - 2 * inset)
let path = CGPath(roundedRect: tile, cornerWidth: r, cornerHeight: r, transform: nil)
// shadow + dark base
ctx.saveGState(); ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 40, color: NSColor.black.withAlphaComponent(0.45).cgColor)
ctx.addPath(path); ctx.setFillColor(NSColor(red: 0.03, green: 0.05, blue: 0.09, alpha: 1).cgColor); ctx.fillPath(); ctx.restoreGState()
ctx.saveGState(); ctx.addPath(path); ctx.clip()
let cs = CGColorSpaceCreateDeviceRGB()
func blob(_ x: CGFloat, _ y: CGFloat, _ rad: CGFloat, _ c: NSColor) {
  let g = CGGradient(colorsSpace: cs, colors: [c.cgColor, c.withAlphaComponent(0).cgColor] as CFArray, locations: [0, 1])!
  ctx.drawRadialGradient(g, startCenter: CGPoint(x: x, y: y), startRadius: 0, endCenter: CGPoint(x: x, y: y), endRadius: rad, options: [])
}
blob(250, 760, 520, NSColor(red: 0.25, green: 0.55, blue: 1.0, alpha: 0.75))
blob(820, 820, 460, NSColor(red: 0.67, green: 0.35, blue: 1.0, alpha: 0.6))
blob(760, 220, 520, NSColor(red: 0.16, green: 0.86, blue: 0.67, alpha: 0.6))
// frosted glass layer
ctx.setFillColor(NSColor.white.withAlphaComponent(0.07).cgColor); ctx.fill(tile)
let sheen = CGGradient(colorsSpace: cs, colors: [NSColor.white.withAlphaComponent(0.28).cgColor, NSColor.white.withAlphaComponent(0).cgColor] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(sheen, start: CGPoint(x: 0, y: tile.maxY), end: CGPoint(x: 0, y: tile.maxY - 330), options: [])
// candlesticks
let candles: [(CGFloat, CGFloat, CGFloat, CGFloat, Bool)] = [(300, 380, 330, 470, false), (390, 420, 400, 520, true), (480, 470, 450, 600, true), (570, 520, 540, 640, false), (660, 570, 560, 720, true), (750, 640, 620, 790, true)]
for (x, o, lo, hi, up) in candles {
  let col = up ? NSColor(red: 0.24, green: 0.86, blue: 0.52, alpha: 1) : NSColor(red: 1, green: 0.30, blue: 0.37, alpha: 1)
  ctx.setStrokeColor(col.withAlphaComponent(0.9).cgColor); ctx.setLineWidth(10)
  ctx.move(to: CGPoint(x: x, y: lo - 40)); ctx.addLine(to: CGPoint(x: x, y: hi + 30)); ctx.strokePath()
  let body = CGRect(x: x - 30, y: min(o, hi - 20) - 10, width: 60, height: abs(hi - 20 - o) + 40)
  ctx.addPath(CGPath(roundedRect: body, cornerWidth: 12, cornerHeight: 12, transform: nil)); ctx.setFillColor(col.cgColor); ctx.fillPath()
}
// rising line with glow
ctx.setShadow(offset: .zero, blur: 30, color: NSColor(red: 0.37, green: 0.88, blue: 0.78, alpha: 1).cgColor)
ctx.setStrokeColor(NSColor.white.cgColor); ctx.setLineWidth(22); ctx.setLineCap(.round); ctx.setLineJoin(.round)
ctx.move(to: CGPoint(x: 230, y: 330)); ctx.addLine(to: CGPoint(x: 420, y: 470)); ctx.addLine(to: CGPoint(x: 560, y: 430)); ctx.addLine(to: CGPoint(x: 800, y: 720)); ctx.strokePath()
ctx.restoreGState()
// glass edge
ctx.addPath(path); ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.35).cgColor); ctx.setLineWidth(5); ctx.strokePath()
img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
