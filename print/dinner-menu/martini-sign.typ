// Martini station sign, 13 x 18 cm. Same style as bar-sign-v2, no QR code.
#import "common.typ": *
#set document(title: "Martini Station")
#set page(width: 130mm, height: 180mm, margin: 0pt)
#set text(font: "Avenir Next", fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt)
#let W = 112mm

#let drink(name, about, note: none) = block(width: 100%, above: 0pt, below: 0pt, {
  set align(center)
  text(size: 17pt, style: "italic", tracking: 0.12em, fill: name-ink, name)
  v(8.5pt)
  text(size: 11.5pt, about)
  if note != none { v(5pt); text(size: 9.5pt, style: "italic", note) }
})

#place(top + center, dy: 9mm, text(font: "Invite Canela Plus", size: 66pt, fill: name-ink)[martini])
#place(top + center, dy: 32.5mm, text(size: 21pt, style: "italic", tracking: 0.12em, fill: name-ink)[station])

#place(top + center, dy: 50.5mm, block(width: W, height: 118.5mm, {
  drink("espresso martini", [vodka, Kahlúa, espresso])
  v(1fr)
  drink("mexican martini", [tequila, Controy, vermouth])
  v(1fr)
  drink("espresso martinez", [rum, Nixta, vanilla, espresso], note: [100% Mexican products])
  v(1fr)
  drink("cucumber martini", [vodka, St-Germain, cucumber])
  v(1fr)
  drink("passion fruit martini", [vodka, passion fruit])
  v(1fr)
  drink("cold brew martini", [rum, Kahlúa, vermouth, cold brew])
  v(1fr)
  drink("carajillo", [Licor 43, espresso])
}))
