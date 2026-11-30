// Bar sign v2 (adds the rest of the bar), 13 x 18 cm (standard 5x7 in frame). Same style as the dinner menu v2.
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
  canela(36pt, whose)
  v(15pt)
  text(size: 19pt, style: "italic", tracking: 0.12em, fill: name-ink, name)
  v(12pt)
  set par(leading: 0.58em)
  text(size: 12.5pt, about)
}

#place(top + center, dy: 8mm, canela(66pt)[signature])
#place(top + center, dy: 34.5mm, text(size: 21pt, style: "italic", tracking: 0.12em, fill: name-ink)[cocktails])

#place(top + left, dx: L, dy: 54mm, block(width: W, grid(
  columns: (1fr, 1fr), column-gutter: 0pt,
  block(width: W / 2, inset: (right: 4mm), drink("his", "amorcito",
    [Our “little love”: \ Mexican rum and \ tropical fruits])),
  block(width: W / 2, inset: (left: 4mm), drink("hers", "mangonada",
    [A grown-up take on a \ Mexican mango treat: \ vodka, mango and \ elderflower])),
)))
#place(top + left, dx: 65mm, dy: 54mm, line(angle: 90deg, length: 45mm, stroke: 0.6pt + name-ink))

#let dot = [#h(0.08em) · #h(0.08em)]
#place(top + center, dy: 110mm, block(width: 114mm, align(center, {
  text(size: 15pt, style: "italic", tracking: 0.12em, fill: name-ink)[also at the bar]
  v(12pt)
  text(size: 10.8pt)[Margarita #text(size: 0.88em, style: "italic")[(or spicy)]#dot Aperol Spritz#dot Beer#dot Wine#dot Well Drinks]
})))

// QR from qr_styles.py (s124): round dots, rounded corners, logo in a ring. Caption underneath.
#let qr = 34mm
#place(bottom + center, dy: -9mm, stack(dir: ttb, spacing: 3mm,
  align(center, box(width: qr, height: qr, {
    place(image("drinks-qr-fancy.svg", width: qr))
    place(center + horizon, image("ac-logo-ink.png", height: qr * 0.2))
  })),
  align(center, text(size: 11pt, style: "italic")[scan for the full drinks menu]),
))
