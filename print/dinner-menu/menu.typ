// The chosen menu (option 6, without names). Dishes live in common.typ.
#import "common.typ": *
#set document(title: "Dinner Menu")
#set page(width: 120mm, height: 180mm, margin: 0pt)
#set text(font: "Avenir Next", fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt)
#let L = 9mm

#place(top + left, dx: L - 1pt, dy: 9mm, canela(66pt)[dinner])
#place(top + right, dx: -L, dy: 38mm, courses(
  86mm, 133.8mm,
  side: right, size: 7.5pt, head: 11.5pt, gap: 5.2pt, under: 6.2pt, lead: 0.33em, track: 0.16em,
))
#place(bottom + left, dx: L, dy: -8mm, legend())
