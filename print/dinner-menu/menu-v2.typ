// The chosen menu (option 6, without names), v2: darker headers, key on the right. Dishes live in common.typ.
#import "common.typ": *
#set document(title: "Dinner Menu")
#set page(width: 120mm, height: 180mm, margin: 0pt)
#set text(font: "Avenir Next", fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt)
#let L = 9mm

#place(top + left, dx: L - 1pt, dy: 9mm, canela(66pt)[dinner])
#place(top + right, dx: -L, dy: 34mm, courses(
  86mm, 130.5mm,
  side: right, size: 7.5pt, head: 11.5pt, gap: 4.7pt, under: 5.8pt, lead: 0.33em, track: 0.16em,
  head-style: (weight: "regular", fill: name-ink),   // same charcoal as "dinner"
))
#place(bottom + right, dx: -L, dy: -8mm, legend())
