// Bar sign, 13 x 18 cm (standard 5x7 in frame). Same style as the dinner menu v2.
#import "common.typ": *
#set document(title: "Signature Cocktails")
#set page(width: 130mm, height: 180mm, margin: 0pt)
#set text(font: "Avenir Next", fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt)
#let L = 11mm
#let W = 130mm - 2 * L

// One column: whose, drink name, description.
#let drink(whose, name, about) = {
  set align(center)
  canela(40pt, whose)
  v(17pt)
  text(size: 19pt, style: "italic", tracking: 0.12em, fill: name-ink, name)
  v(14pt)
  set par(leading: 0.58em)
  text(size: 12.5pt, about)
}

#place(top + center, dy: 10mm, canela(72pt)[signature])
#place(top + center, dy: 39mm, text(size: 24pt, style: "italic", tracking: 0.12em, fill: name-ink)[cocktails])

#place(top + left, dx: L, dy: 63mm, block(width: W, grid(
  columns: (1fr, 1fr), column-gutter: 0pt,
  block(width: W / 2, inset: (right: 4mm), drink("his", "amorcito",
    [Our “little love”: \ Mexican rum and \ tropical fruits])),
  block(width: W / 2, inset: (left: 4mm), drink("hers", "mangonada",
    [A grown-up take on a \ Mexican mango treat: \ vodka, mango and \ elderflower])),
)))
#place(top + left, dx: 65mm, dy: 63mm, line(angle: 90deg, length: 49mm, stroke: 0.6pt + name-ink))

// QR with the website logo in its cleared centre, caption underneath
#let qr = 34mm
#place(bottom + center, dy: -10mm, stack(dir: ttb, spacing: 3.2mm,
  align(center, box(width: qr, height: qr, {
    place(image("drinks-qr.svg", width: qr))
    place(center + horizon, image("ac-logo-ink.png", height: qr * 9.4 / 37))
  })),
  align(center, text(size: 12pt, style: "italic")[scan for the full drinks menu]),
))
