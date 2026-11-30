// Ceremony program, a concert-program take: cover, the music, the ceremony, the company.
// Four 5.5 x 8.5 in pages; print as a folded booklet (letter sheet, both sides). Same style as the dinner menu v2.
// ./build.sh program  -> program.pdf
#import "common.typ": *
#set document(title: "Ceremony Program")
#set page(width: 5.5in, height: 8.5in, margin: (x: 13mm, top: 12mm, bottom: 12mm))
#set text(font: "Avenir Next", size: 8.6pt, fill: ink, lang: "en", hyphenate: false)
#set par(spacing: 0pt, leading: 0.5em)

// ---- Still to decide: flip these, or fill them in, and rebuild ------------------------------
#let circling = true            // Helen asked whether to include it
// Each song can take a lyric (your own pick); it replaces the note under the title when set.
// ------------------------------------------------------------------------------------------------

#let tracked(size, body) = text(size: size, style: "italic", tracking: 0.12em, fill: name-ink, body)
#let small-caps(body) = text(size: 6.6pt, weight: "medium", tracking: 0.28em, fill: name-ink, upper(body))
#let rule(w: 100%) = line(length: w, stroke: 0.5pt + name-ink)
// Canela only has the invitation's letters (A B C a d e g h i m n o r s t u y), so titles stick to those
#let page-title(t, sub) = align(center, {
  canela(54pt, t)
  v(16pt)
  tracked(13pt, sub)
})
#let dots = box(width: 1fr, inset: (x: 3pt), repeat(gap: 2.4pt)[#text(fill: luma(120))[.]])

// ================================ 1 · cover ================================
#align(center, {
  v(6mm)
  tracked(11.5pt)[the wedding ceremony of]
  v(7mm)
  names(40pt)
  v(10mm)
  image("cape-sketch.png", width: 100%)
  v(1fr)
  small-caps[Saturday, the twelfth of December]
  v(5pt)
  small-caps[two thousand twenty-six #h(0.3em)·#h(0.3em) four o’clock]
  v(14pt)
  tracked(11pt)[The Cape, a Thompson Hotel]
  v(4pt)
  tracked(11pt)[Cabo San Lucas]
  v(14mm)
  text(size: 7.5pt, style: "italic")[with music by Cabo Strings, violin & cello]
  v(4mm)
})
#pagebreak()

// ================================ 2 · the music ================================
// One piece: title …… composer, then an optional lyric or note, then who walks to it.
#let piece(title, by, who, note: none, lyric: none) = block(width: 100%, breakable: false, {
  text(size: 10.5pt, style: "italic", fill: name-ink, title)
  dots
  text(size: 7.8pt, tracking: 0.04em, by)
  let line = if lyric != none [“#lyric”] else { note }
  if line != none { v(4.5pt); text(size: 8pt, style: "italic", fill: luma(70), line) }
  v(5.5pt)
  text(size: 8.6pt, who)
})
#let part(t) = { align(center, small-caps(t)); v(9pt) }

#page-title[songs][in order of appearance]
#v(8mm)

#part[prelude]
#align(center, text(style: "italic")[Cabo Strings welcome you as you are seated])
#v(1fr)

#part[processional]
#piece([Hallelujah], [Leonard Cohen],
  [Dr. Helen Berger, #text(style: "italic")[officiant] \
   Tony Caggiano & Parviz Bahmanyar, #text(style: "italic")[grandparents]],
  // note: [A hymn about love in all its forms, holy and human at once.],
  // lyric: [Put the lyric here],
)
#v(1fr)
#piece([Heat Waves], [Glass Animals],
  [The wedding party],
  // note: [A song about missing someone, for everyone who crossed an ocean to be here.],
  // lyric: [Put the lyric here],
)
#v(1fr)
#piece([Shah Doomad], [Vigen, arr. Daniel Raban],
  [Arya Boudaie, with his parents Partow & Shahrokh],
  // note: [The Persian song for the groom: the _shah-damad_, king for a day.],
  // lyric: [Put the lyric here],
)
#v(1fr)
#piece([Sunflower], [Post Malone & Swae Lee],
  [Omid Azemun, #text(style: "italic")[ring bearer]],
  // note: [A bright one for our brightest guest.],
  // lyric: [Put the lyric here],
)
#v(1fr)
#piece([Can’t Help Falling in Love], [Elvis Presley],
  [Christa Caggiano, with her parents Mary Clare & Jim],
  // note: [Some things are meant to be.],
  // lyric: [Put the lyric here],
)
#v(1fr)

#part[recessional]
#piece([As It Was], [Harry Styles],
  [Mr. & Mrs., and everyone after them],
  // note: [Out into the evening, as husband and wife.],
  // lyric: [Put the lyric here],
)
#pagebreak()

// ================================ 3 · the ceremony ================================
#let movements = (
  ([Welcome], [Dr. Helen Berger welcomes us under the _chuppah_, a canopy open on all sides like the home Abraham and Sarah kept open to guests. Our families walk us here because a marriage is held up by the people around it.]),
  ([Zikaron], [In memory of those we love, who are with us in spirit:
    #v(4.5pt)
    #text(size: 7.6pt, style: "italic", fill: luma(70))[Farah Nowrouzi #h(0.3em)·#h(0.3em) Houshang Nowrouzi #h(0.3em)·#h(0.3em) Shokrollah & Monawar Boudaie \ Michael Caggiano #h(0.3em)·#h(0.3em) Grace Caggiano #h(0.3em)·#h(0.3em) Harriet Caggiano]
    #v(4.5pt)
    _Zikhronam livrakha:_ may their memory be a blessing.]),
  ..if circling { (([The Circling], [Each of us circles the other three times, drawing a circle of care around the person we love.]),) },
  ([Kiddush], [Eli Boudaie blesses the wine, the Jewish symbol of joy, and we share our first cup.]),
  ([The Vows], [The promises we wrote for each other.]),
  ([The Rings], [Unbroken circles, given and received.]),
  ([A Reading], [Elizabeth Caggiano reads 1 Corinthians 13:4–8, beloved in Christa’s Catholic tradition. Its love that bears all things and never ends echoes the Song of Songs: “many waters cannot quench love.”]),
  ([The Tallit], [Arya’s parents wrap us together in a prayer shawl, to shelter us as one.]),
  ([Sheva Brachot], [The Seven Blessings, read in Hebrew and English by our parents, siblings and family, in English interpretations written by Christa’s family. They celebrate creation, joy, and the home we are building together.]),
  ([Kalleh Ghand & Honey], [Two sweet traditions from the Persian _sofreh aghd_. As Melisa Bahmanyar and Dr. Bruna Balliu, two wives whose marriages we admire, rub cones of sugar over our heads, we each dip a finger in honey and feed it to the other, so that our life together begins sweet.]),
  ([Pronouncement & the Glass], [We are declared married, and together we break a glass.]),
)
#let numeral(i) = numbering("I", i)

#page-title[order][of the ceremony]
#v(7mm)
#block(height: 1fr, {
  for (i, (t, about)) in movements.enumerate() {
    if i > 0 { v(1fr) }
    grid(columns: (11mm, 1fr), align: (right + top, left + top), column-gutter: 4mm,
      text(size: 9.5pt, style: "italic", fill: luma(120), numeral(i + 1)),
      {
        text(size: 10.5pt, style: "italic", tracking: 0.05em, fill: name-ink, t)
        v(3.5pt)
        set par(leading: 0.55em)
        about
      })
  }
})
#pagebreak()

// ================================ 4 · the company ================================
#let role(r, body) = block(width: 100%, breakable: false, align(center, {
  small-caps(r)
  v(5.5pt)
  set par(leading: 0.62em)
  text(size: 9.5pt, body)
}))

#page-title[gratitude][to everyone standing with us]
#v(10mm)
#block(height: 1fr, {
  role[officiant][Dr. Helen Berger \
    #block(width: 94mm, above: 0pt, {v(4pt); set par(leading: 0.55em); text(size: 7.6pt, style: "italic", fill: luma(70))[A sociologist of religion and the author of books on how people make meaning through ritual and community. She is our mentor and friend, and we could not imagine anyone better to bring our traditions together.]})]
  v(1fr)
  grid(columns: (1fr, 1fr), column-gutter: 4mm,
    role[parents of the groom][Partow & Shahrokh Boudaie],
    role[parents of the bride][Mary Clare & Jim Caggiano])
  v(1fr)
  role[grandparents][Parviz Bahmanyar #h(0.4em)·#h(0.4em) Tony Caggiano]
  v(1fr)
  // Groom's side on the left, bride's on the right. Honors slides up into the space under the
  // shorter bridesmaids list so its last line sits level with the ring bearer.
  let col = (5.5in - 26mm - 4mm) / 2
  let gap = 14pt
  let left = {
    role[best man][Eli Boudaie]
    v(gap)
    role[groomsmen][
      James Caggiano \
      Kevin Caggiano \
      Sebastian Sassoon \
      Tristan Bahmanyar \
      Matthew Caggiano \
      Jonah Berman \
      Jaden Bahmanyar]
    v(1fr, weak: true)
    v(gap)
    role[ring bearer][Omid Azemun]
  }
  let right = {
    role[maid of honor][Elizabeth Caggiano]
    v(gap)
    role[bridesmaids][
      Ayla Pavelka \
      Daniella Sassoon \
      Sophia Berman \
      Celine Boudaie]
    v(1fr)
    role[honors][Melisa Bahmanyar \ Dr. Bruna Balliu \ Peyman Bahmanyar]
  }
  context {
    let h = calc.max(measure(block(width: col, left)).height, measure(block(width: col, right)).height + gap)
    grid(columns: (col, col), column-gutter: 4mm,
      block(height: h, left), block(height: h, right))
  }
  v(1fr)
  role[music][Cabo Strings #h(0.2em) #text(style: "italic")[violin & cello]]
  v(1fr)
  align(center, {
    rule(w: 18mm)
    v(10pt)
    set par(leading: 0.6em)
    text(size: 8.6pt, style: "italic")[Take any pictures? Please share them with all the guests here.]
    v(9pt)
    // QR from qr_styles.py (s124, same as the bar sign), pointing at the photo feed
    let qr = 27mm
    box(width: qr, height: qr, {
      place(image("feed-qr-fancy.svg", width: qr))
      place(center + horizon, image("ac-logo-ink.png", height: qr * 0.2))
    })
    v(4pt)
    text(size: 7pt, tracking: 0.08em, fill: luma(90))[aryachrista.wedding/feed]
  })
})
