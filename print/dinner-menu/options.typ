#import "common.typ": *
#set document(title: "Dinner Menu - layout options")
#set page(width: 120mm, height: 180mm, margin: 0pt)
#set text(font: "Avenir Next", fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt)
#show heading: none   // headings only feed the PDF bookmarks

#let L = 9mm
#let W = 102mm
#let mark(t) = place(heading(outlined: true, bookmarked: true, t))
#let at(x, y, body) = place(top + left, dx: x, dy: y, body)
#let atr(y, body) = place(top + right, dx: -L, dy: y, body)
#let foot(side: left, dx: L) = place(bottom + side, dx: dx, dy: -8mm, legend())
#let sketch(w) = image("cape-sketch.png", width: w)

// A1  no illustration
#mark("1  No illustration")
#at(L, 14mm, thin(11.5pt)[dinner menu])
#at(L - 0.8pt, 20.5mm, names(38pt))
#at(L, 40.5mm, courses(W, 123mm, gap: 4.9pt, under: 7.2pt, head: 13pt, size: 8.25pt))
#foot()
#pagebreak()

// A2  small illustration, wholly above the text
#mark("2  Smaller illustration above the text")
#atr(8mm, sketch(36mm))
#at(L, 38mm, thin(10.2pt)[dinner menu])
#at(L - 0.5pt, 43.6mm, names(28pt))
#at(L, 57.5mm, courses(W, 106.5mm, gap: 4.3pt, under: 6pt))
#foot()
#pagebreak()

// A3  full-size illustration, smaller text below it
#mark("3  Full-size illustration, smaller text")
#atr(8mm, sketch(56mm))
#at(L, 52mm, thin(9pt)[dinner menu])
#at(L - 0.4pt, 56.8mm, names(24pt))
#at(L, 69mm, courses(W, 97mm, size: 7.2pt, head: 11pt, gap: 4.1pt, under: 5.4pt))
#foot()
#pagebreak()

// A4  illustration beside the desserts
#mark("4  Illustration beside the desserts")
#at(L, 12mm, thin(11pt)[dinner menu])
#at(L - 0.7pt, 18.2mm, names(34pt))
#at(L, 37mm, courses(W, 122mm, gap: 5pt, under: 7.4pt, head: 13pt))
#place(bottom + right, dx: -L, dy: -8mm, sketch(40mm))
#foot()
#pagebreak()

// B: right-aligned courses, title top left -------------------------------
#let rcourses(y, hgt, ..a) = atr(y, courses(86mm, hgt, side: right, size: 7.3pt, head: 11pt, gap: 5.2pt, under: 6pt, lead: 0.33em, track: 0.16em, ..a))

#mark("5  MENU title, right-aligned")
#at(L - 1pt, 11mm, text(size: 50pt, weight: "thin", tracking: 0.06em)[MENU])
#at(L, 28mm, names(22pt))
#rcourses(40mm, 131.8mm)
#foot()
#pagebreak()

#mark("6  dinner title in Canela, right-aligned")
#at(L - 1pt, 9mm, canela(66pt)[dinner])
#at(L, 32mm, thin(13pt, tracking: 0.04em)[Arya & Christa])
#rcourses(41mm, 130.8mm)
#foot()
#pagebreak()

#mark("7  Names as the title, right-aligned")
#at(L, 9mm, thin(11pt)[dinner menu])
#at(L - 1pt, 15.5mm, canela(42pt)[#set par(leading: 0.24em); #arya#k(139)#amp \ #christa])
#rcourses(44mm, 127.8mm)
#foot()
#pagebreak()

#mark("8  MENU title with illustration, right-aligned")
#atr(8mm, sketch(42mm))
#at(L - 1pt, 13mm, text(size: 44pt, weight: "thin", tracking: 0.05em)[MENU])
#at(L, 28mm, names(20pt))
#rcourses(45mm, 126.8mm)
#foot()
#pagebreak()

// Back
#set page(fill: ink)
#mark("9  Back of the card")
#place(center + horizon, dy: -6mm, dx: 0mm, image("cape-sketch-white.png", width: 92mm))
#place(center + horizon, dy: 42mm, names(26pt, fill: paper))
