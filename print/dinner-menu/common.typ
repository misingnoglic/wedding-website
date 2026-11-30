// Shared by every layout: ink, fonts, names, dishes.
#let ink = luma(0)          // 100% K once build.sh maps it to DeviceGray
#let name-ink = luma(53)    // the invitation's #353535
#let paper = luma(255)

#let thin(size, body, ..a) = text(..((size: size, weight: "thin", style: "italic") + a.named()), body)

// Names: the invitation's letterforms and hand kerning
#let k(n) = h(n * 1em / 1000)
#let amp = box(baseline: -0.03em, text(font: "Invite Ampersand", size: 0.8em)[&])
#let arya = [A#k(10)r#k(40)y#k(-20)a]
#let christa = [C#k(5)h#k(-5)r#k(5)i#k(5)st#k(-5)a]
#let canela(size, body, fill: name-ink) = text(font: "Invite Canela", size: size, fill: fill, body)
#let names(size, fill: name-ink) = canela(size, fill: fill, box[#arya#k(139)#amp#k(150)#christa])

// Line breaks: #n only in the right-aligned (narrow) layouts, #w only in the wide ones
#let narrow = state("narrow", false)
#let n = context if narrow.get() { linebreak() }
#let w = context if not narrow.get() { linebreak() }

#let menu = (
  ("appetizers", (
    ([Guacamole, pico de gallo, #n Cotija cheese, corn tortilla chips], "GF"),
    ([Clam ceviche with chiles toreados, soy sauce and lemon], "DF GF"),
    ([Bean hummus, garlic grissini], ""),
    ([Grilled octopus salad, artichoke, #n kale and fennel vinaigrette], "DF GF"),
    ([Tomato with basil tapenade crostini], "DF"),
    ([Bluefin tuna on corn tostada, avocado, #n cucumber and citrus soy sauce], "DF GF"),
    ([Fusilli and heirloom salad, #n feta cheese, nuts and basil pesto], ""),
  )),
  ("mains", (
    ([Beef lasagna, béchamel, asadero #n and mozzarella cheese, roasted tomatoes], ""),
    ([Spiced chipotle and olive salmon empanadas], "DF"),
    ([Eggplant and pumpkin ratatouille, #n pomodoro sauce, Grana Padano], "GF"),
    ([Shrimp, mussel and chicken paella, #n artichoke, vegetables #w and lemon wedge], "GF"),
    ([Grilled organic vegetables #n with traditional chimichurri], "DF GF VG"),
  )),
  ("from the grill", (
    ([Giga oyster with herbed butter], "GF"),
    ([“Almeja rellena” chocolata clam, pico de gallo, #n asadero cheese #w and spiced chipotle cream sauce], "GF"),
    ([Pasilla and piloncillo marinated rack of lamb], "DF GF"),
    ([Roasted local catch, parsley butter sauce, #n capers and lime], "GF"),
    ([Roasted rump steak with balsamic and rosemary glaze], "DF GF"),
  )),
  ("desserts", (
    ([Pistachio baklava], ""),
    ([Éclair with rosemary and goat cheese cream], ""),
    ([Opera cake with dates and caramel], ""),
    ([Orange cheesecake], ""),
  )),
)

#let tags(t) = if t != "" [#sym.space.nobreak#box(text(size: 0.8em, style: "italic", t))]
#let legend(size: 6.4pt) = text(size: size, style: "italic")[DF dairy free #h(0.8em) GF gluten free #h(0.8em) VG vegetarian]

// The four courses, stretched to fill `height` (slack goes between courses)
#let courses(width, height, size: 8.15pt, head: 12.5pt, gap: 4.6pt, under: 6.6pt, lead: 0.42em, side: left, track: 0pt, head-style: (:)) = block(width: width, height: height, {
  narrow.update(side == right)
  set text(size: size)
  set par(leading: lead, hanging-indent: if side == left { 8pt } else { 0pt })
  set align(side)
  for (i, (title, dishes)) in menu.enumerate() {
    if i > 0 { v(1fr) }
    block(above: 0pt, below: under, thin(head, title, tracking: track, ..head-style))
    for (j, (d, t)) in dishes.enumerate() {
      block(above: if j == 0 { 0pt } else { gap }, below: 0pt, par[#d#tags(t)])
    }
  }
})
