// Persian dinner menu, two sides, large type for one elderly reader.
// Each dish: plain Persian name, then what it actually is. English on the left is for staff/family.
#import "common.typ": ink, name-ink
#set document(title: "Dinner Menu (Persian)")
#set page(width: 120mm, height: 180mm, margin: (x: 9mm, top: 6mm, bottom: 7mm))
#set text(font: ("Damascus", "Geeza Pro", "Avenir Next"), fill: ink, lang: "fa", dir: rtl, hyphenate: false)
#set par(spacing: 0pt, leading: 0.5em)

#let nast(size, body, h) = block(height: h, width: 100%, above: 0pt, below: 0pt, align(right + horizon, text(font: "Noto Nastaliq Urdu", size: size, fill: name-ink, body)))

#let dish(fa, en, about) = block(above: 0pt, below: 0pt, breakable: false, width: 100%, {
  grid(columns: (auto, 1fr), align: (right + bottom, left + bottom),
    text(size: 12.5pt, weight: "semibold", bottom-edge: "baseline", fa),
    text(font: "Avenir Next", dir: ltr, lang: "en", size: 7pt, style: "italic", fill: luma(70), bottom-edge: "baseline", en))
  if about != none { v(4.6pt); text(size: 10.5pt, about) }
})

#let course(title, dishes) = {
  nast(18pt, title, 11mm)
  for (i, d) in dishes.enumerate() { if i > 0 { v(1fr, weak: false) }; dish(..d) }
}

#block(height: 167mm, width: 100%, {
  nast(44pt, [شام], 17mm)
  v(1fr)
  course([پیش‌غذا], (
    ([گواکاموله], "Guacamole", [آووکادوی له‌شده با گوجه و پیاز (شبیه سالاد شیرازی)، پنیر و چیپس ذرت]),
    ([صدف خام با آب‌لیمو], "Clam ceviche", [صدف خوابانده در آب‌لیمو، با سس سویا و فلفل تند برشته]),
    ([حمص لوبیا], "Bean hummus", [پورهٔ لوبیا به سبک حمص، با نان باریک و ترد سیردار]),
    ([سالاد هشت‌پای کبابی], "Grilled octopus salad", [هشت‌پا (اختاپوس) با کنگر فرنگی، برگ کلم و سس سرکه و رازیانه]),
    ([نان برشته با گوجه، ریحان و خمیر زیتون], "Tomato crostini", none),
    ([ماهی تن روی نان ذرت ترد], "Bluefin tuna tostada", [ماهی تن (معمولا خام) با آووکادو، خیار و سس سویا و مرکبات]),
    ([سالاد ماکارونی], "Fusilli salad", [ماکارونی پیچی با گوجه، پنیر فتا، آجیل و سس ریحان]),
  ))
  v(1fr)
  course([غذای اصلی], (
    ([لازانیای گوشت], "Beef lasagna", [ماکارونی ورقه‌ای با گوشت گاو، سس سفید، پنیر و گوجهٔ تنوری]),
    ([پیراشکی ماهی آزاد], "Salmon empanadas", [شبیه سمبوسه، با ماهی آزاد (سالمون)، زیتون و فلفل دودی؛ کمی تند]),
    ([خوراک بادمجان و کدو], "Ratatouille", [شبیه یتیمچه، با کدوحلوایی، سس گوجه و پنیر ایتالیایی]),
    ([پلوی اسپانیایی (پائیا)], "Paella", [پلو با میگو، صدف، مرغ، کنگر فرنگی، سبزیجات و لیمو]),
    ([سبزیجات کبابی], "Grilled vegetables", [با سس جعفری، سیر، سرکه و روغن زیتون]),
  ))
})
#pagebreak()
#block(height: 167mm, width: 100%, {
  course([کبابی و تنوری], (
    ([صدف کبابی با کره], "Giga oyster", [صدف اویستر با کره و سبزی‌های معطر]),
    ([صدف شکم‌پر], "Almeja rellena", [صدف محلی با گوجه و پیاز خرد، پنیر و سس خامه‌ای فلفل دودی؛ کمی تند]),
    ([شیشلیک بره], "Rack of lamb", [دندهٔ بره، خوابانده در فلفل ملایم و شکر نیشکر]),
    ([ماهی تازهٔ محلی], "Local catch", [ماهی تنوری با سس کره و جعفری، کیپر (غنچهٔ ترش‌وشور) و لیموترش]),
    ([استیک گوشت گاو], "Rump steak", [گوشت تنوری با سس سرکهٔ شیرین ایتالیایی و رزماری]),
  ))
  v(1fr)
  course([دسر], (
    ([باقلوای پسته‌ای], "Pistachio baklava", none),
    ([اکلر (نان خامه‌ای)], "Éclair", [با کرم پنیر بز و رزماری]),
    ([کیک اپرا], "Opera cake", [کیک لایه‌لایه با خرما و کارامل]),
    ([چیزکیک پرتقالی], "Orange cheesecake", [کیک پنیری نرم با طعم پرتقال]),
  ))
})
