<div align="center">

<img src="docs/images/banner-ar.jpg" alt="Connect AI for Adobe" width="100%">

<p dir="rtl"><b>خلّي Claude، أو أي وكيل AI بيحكي MCP، يشتغل جوّا After Effects وPremiere Pro وPhotoshop وIllustrator الحقيقيين على جهازك.</b></p>

[![npm](https://img.shields.io/npm/v/connect-ai-adobe-mcp?style=flat-square&color=E90507)](https://www.npmjs.com/package/connect-ai-adobe-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-E90507?style=flat-square)](LICENSE)
![macOS · Windows](https://img.shields.io/badge/macOS%20·%20Windows-555555?style=flat-square)
![Adobe 2024+](https://img.shields.io/badge/Adobe-2024%2B-470C17?style=flat-square)
![Node 20+](https://img.shields.io/badge/node-20%2B-555555?style=flat-square)
![MCP](https://img.shields.io/badge/MCP-server-E90507?style=flat-square)
[![M8ven Score](https://m8ven.ai/badge/mcp/ihsanalapsi-connect-ai-adobe-mcp-hwhfgq?v=72d22442a21c7a494e06e1b31a8341bb)](https://m8ven.ai/mcp/ihsanalapsi-connect-ai-adobe-mcp-hwhfgq?s=readme)

<p dir="rtl"><b>العربية</b> · <a href="README.md">English</a></p>

<p dir="rtl"><a href="#شوفه-عم-يشتغل">شوفه عم يشتغل</a> · <a href="#التنصيب">التنصيب</a> · <a href="#شو-بيعمل-claude-بكل-برنامج">شو بيعمل</a> · <a href="#الأمان">الأمان</a> · <a href="#كيف-بيشتغل">كيف بيشتغل</a></p>

</div>

<div dir="rtl">

## شوفه عم يشتغل

هالفيديو (16 ثانية) عمله Claude كله عن طريق هالجسر: كل طبقة وكاميرا وتغبيش عمق ونقطة حركة جوّا After Effects، وبعدين المونتاج بـ Premiere Pro مع الأصوات على 14 تراك، والتصدير.

</div>

<div align="center">
<img src="docs/images/teaser.gif" alt="الفيديو يلي عمله Claude بـ After Effects وPremiere Pro" width="88%">
<br><sub><a href="https://github.com/ihsanalapsi/connect-ai-adobe-mcp/releases/latest/download/connect-ai-teaser.mp4">بجودة كاملة مع الصوت (mp4)</a></sub>
</div>

<p dir="rtl">وهيك كان Claude عم يبنيه: كل لقطة بتطلع بالكومبوزيشن جوّا After Effects أول ما توصل دفعتها (مسرّع 7 مرات).</p>

<div align="center">
<img src="docs/images/claude-builds-in-after-effects.gif" alt="Claude عم يبني الفيديو جوّا After Effects عن طريق الجسر، لقطة لقطة (مسرّع)" width="88%">
</div>

<div dir="rtl">

## شو بيميّزه

- **البرامج الحقيقية، مباشرة وبالاتجاهين:** الجسر بيشتغل جوّا كل برنامج. Claude بيقرا مشروعك وبيغيّر فيه، وإنت بتكمّل بنفس الملف بإيدك.
- **دفعات آمنة:** التغييرات المرتبطة ببعض بتمشي كدفعة وحدة. وإذا خطوة فشلت، الدفعة كلها بتنلغى وملفك بيرجع متل ما كان. وبـ After Effects وPhotoshop الدفعة خطوة وحدة بـ Undo.
- **Claude بيشوف شو عمل:** بعد أي تغيير بيطلب فريم أو لوح الرسم وبترجعله الصورة، فبيفحص شغله لحاله.
- **العربي صح:** فقرات من اليمين لليسار، والجمل المخلوطة مع الإنجليزي بترتيبها الصح، وخطوط بتكتب عربي، وأرقام هندية.
- **أربع برامج بنفس الشكل:** نفس نوع الأدوات لـ After Effects وPremiere Pro وPhotoshop وIllustrator، عالماك وعويندوز.
- **مجاني وعالجهاز:** رخصة MIT. بلا حسابات، وولا شي بيطلع من جهازك.

## التنصيب

</div>

<table dir="rtl">
<tr>
<td width="50%" valign="top" dir="rtl">

### لـ Claude Desktop

[![Download the extension](https://img.shields.io/badge/Download-connect--ai--adobe--mcp.mcpb-E90507?style=for-the-badge)](https://github.com/ihsanalapsi/connect-ai-adobe-mcp/releases/latest/download/connect-ai-adobe-mcp.mcpb)

1. اكبس عالملف كبستين، أو اسحبه لـ *Settings › Extensions*، وبعدين **Install**.
2. بالمحادثة قول لـ Claude «جهّز الجسر»، فبيركّب الإضافة جوّا برامج Adobe.
3. سكّر وافتح أي برنامج Adobe كان مفتوح.

الإضافة بيشغّلها Claude Desktop بنفسه، وبإعداداتها في زر **قراءة بس**.

</td>
<td width="50%" valign="top" dir="rtl">

### لـ Claude Code

<div dir="ltr">

```text
/plugin marketplace add ihsanalapsi/connect-ai-adobe-mcp
/plugin install connect-ai-adobe@connect-ai-adobe
```

</div>

بيضيف الجسر، ومعه دليل قصير بيعلّم Claude كيف يشتغل بالبرامج: يقرا أول، ويعدّل بدفعات آمنة، ويشوف النتيجة، ويكتب العربي صح. بعدها قول لـ Claude «جهّز الجسر». بدّه Node.js 20 أو أحدث.

</td>
</tr>
</table>

<div dir="rtl">

### بسطر واحد بالتيرمنال

<div dir="ltr">

```sh
npx connect-ai-adobe-mcp install
```

</div>

عالويندوز، بـ PowerShell، اكتب `npx.cmd` بدل `npx` (الإعداد الافتراضي تبع PowerShell بيمنع `npx` نفسه، برسالة «running scripts is disabled on this system»):

<div dir="ltr">

```powershell
npx.cmd connect-ai-adobe-mcp install
```

</div>

بيجهّز جهة Adobe، وبيسجّل الجسر عند Claude Code وكل بروفايل بـ Claude Desktop. بدّه Node.js 20 أو أحدث. وبعدها ما بتحتاج التيرمنال أبداً: Claude بيفحص وبيصلّح من المحادثة.

<details>
<summary><b>من نسخة عن الريبو</b> (ماك وويندوز)</summary>

<div dir="ltr">

```sh
git clone https://github.com/ihsanalapsi/connect-ai-adobe-mcp
cd connect-ai-adobe-mcp
./install.sh            # Windows: powershell -ExecutionPolicy Bypass -File install.ps1
```

</div>

المنصّب:

1. بيعمل ملف إعدادات فيه رمز ربط عشوائي (`~/.connect-ai-adobe-mcp/config.json`)،
2. بيلاقي كل برامج Adobe المدعومة عالجهاز،
3. بيركّب إضافة *Connect AI*، وبيسمح بالإضافات غير الموقّعة (إعداد `PlayerDebugMode` تبع Adobe)،
4. بيفعّل خيار السكربتات بـ After Effects (*Allow Scripts to Write Files and Access Network*) إذا كان مسكّر،
5. بيسجّل الجسر باسم `adobe` عند Claude Code وكل بروفايل بـ Claude Desktop، بعد ما ياخد نسخة خاصة ومؤرّخة من إعدادات كل واحد،
6. بيشغّل الطبيب.

بعدها سكّر وافتح أي برنامج Adobe كان مفتوح. الجسر بيبلّش مع البرنامج لحاله.

</details>

<details>
<summary><b>أي أداة MCP تانية</b></summary>

شغّل الخادم هيك:

<div dir="ltr">

```json
{ "command": "npx", "args": ["-y", "connect-ai-adobe-mcp", "serve"] }
```

</div>

</details>

<details>
<summary><b>فحص التنصيب</b></summary>

اطلب من Claude **يفحص الجسر**. بيشغّل `adobe_doctor`، يلي بيفحص كل برنامج والإضافة والاتصال، وبيصلّح يلي بيقدر عليه (بـ `adobe_setup`، بعد ما يسألك).

ومن التيرمنال، نفس الفحص:

<div dir="ltr">

```sh
npx connect-ai-adobe-mcp doctor --lang ar
npx.cmd connect-ai-adobe-mcp doctor --lang ar     # Windows PowerShell
```

</div>

</details>

## شو بيعمل Claude بكل برنامج

</div>

<table dir="rtl">
<tr>
<td width="50%" valign="top" dir="rtl">

<img src="docs/images/aftereffects.jpg" alt="After Effects: كومبوزيشن الإعلان، تمان لقطات بعلاماتها وكاميراتها ونقاط حركتها" width="100%">

**After Effects:** كومبوزيشنات، وكل أنواع الطبقات (نص، وألوان، وأشكال، وكاميرا، وضو، وملفات)، و3D، وربط الطبقات ببعض، ونقاط حركة بتسهيل أو ثابتة أو خطّية، وكاميرات بعمق ميدان، وexpressions، وأي إيفكت، وماسكات، وماركرز، واستيراد وتبديل ملفات، ورندر بالخلفية بـ `aerender`.

</td>
<td width="50%" valign="top" dir="rtl">

<img src="docs/images/premiere.jpg" alt="Premiere Pro: مونتاج الإعلان، الرندر على V1 والأصوات على 14 تراك" width="100%">

**Premiere Pro:** مشاريع ومجلدات، وتسلسلات من كليبات أو قوالب، وتراكات فيديو وصوت قد ما بدّه المونتاج، وحط وقص وتحريك كليبات، وحركة وشفافية بنقاط حركة، وإيفكتات صوت وصورة، وانتقالات، وماركرز، وقوالب Motion Graphics بنصّها، وتصدير.

</td>
</tr>
<tr>
<td width="50%" valign="top" dir="rtl">

<img src="docs/images/photoshop.jpg" alt="Photoshop: بوستر بطبقات، فيه عناصر 3D كـ Smart Object ونص عربي" width="100%">

**Photoshop:** مستندات، وطبقات نص وأشكال وتعبئة ومجموعات، ونقل وتكبير وتدوير وشفافية ودمج وترتيب، وصور كـ Smart Object، وفلاتر (تمويه، وضجيج، وحدّة، وأبيض وأسود، وسطوع وتباين)، وتصدير PNG وJPG، وحفظ PSD.

</td>
<td width="50%" valign="top" dir="rtl">

<img src="docs/images/illustrator.jpg" alt="Illustrator: لوح فيكتور على تلات طبقات: شبكة، ورسم، ونص عربي" width="100%">

**Illustrator:** مستندات وطبقات، ومستطيلات وأشكال مدوّرة ونجوم وخطوط ومسارات حرّة، ونص من اليمين لليسار، ونقل وتكبير وتدوير وتلوين وترتيب وتجميع، وصور، وتصدير PNG وJPG وSVG وPDF، وحفظ AI.

</td>
</tr>
</table>

<div dir="rtl">

كل صورة فوق هي شباك حقيقي: Claude بنى هالملفات عن طريق الجسر.

### جرّب تقول

> بـ After Effects اعمل كومبوزيشن عرضي فيه اللوغو تبعي على مدار 3D، وكاميرا بتقرّب مع عمق ميدان، وعنوان عربي طالع لفوق. ورجيني الفريم 4، وبعدين رندره.

> بـ Premiere حط هالرندر على تسلسل جديد، وزيد تراكات للصوت، وحط «ووش» على كل قصّة وضربتين عالنهاية، وصدّره.

</div>

<div dir="rtl">

<details>
<summary><b>كل الأدوات</b></summary>

كل برنامج إله نفس شكل الأدوات، بأوّلها اسمه المختصر (`ae_` و`pr_` و`ps_` و`ai_`):

- `<app>_<command>`: أداة لكل أمر (يقرا المشروع، يعمل، يغيّر، يحرّك، يستورد، يصدّر…).
- `<app>_batch`: كذا أمر ورا بعض كدفعة وحدة، ومعها صورة بالآخر إذا بدك.
- `<app>_snapshot`: النتيجة كصورة.
- `<app>_run_script`: سكربت حر لأي شي تاني، وبيسألك قبل كل مرة.
- `adobe_status`: شو البرامج المنصّبة والمفتوحة والموصولة، ووضع الأمان.
- `adobe_fonts`: الخطوط المنصّبة، ومين منها بيكتب عربي.
- `adobe_setup`: بيجهّز جهة Adobe من المحادثة.
- `adobe_doctor`: بيفحص التنصيب كله وبيقول كيف ينحل كل مشكلة، فـ Claude ما بيبعتك عالتيرمنال أبداً.
- `adobe_scripts`: بيقرا أو بيغيّر كيف بتنوافق السكربتات الحرة (بيسأل كل مرة، أو مسموحة، أو مسكّرة). وتفعيل «مسموحة» بدّه موافقتك، والجسر نفسه بيسألك.

المواقع بالبكسل من الزاوية الفوقانية اليسار، والأوقات بالثواني، والألوان `[r, g, b]` من 0 لـ 1. مجرّب بنسخ 2027 على ماك وعلى ويندوز 11.

</details>

## الأمان

لأنو Claude بيشتغل بملفاتك الحقيقية، الجسر معمول لحتى يكون الغلط رخيص.

- **الدفعة بتنلغى إذا فشلت:** إذا أي أمر بالدفعة فشل، كل يلي عملته بينلغى، والغلط بيقول أي أمر فشل.
- **نسخة احتياطية قبل أول تعديل:** قبل ما يغيّر Claude ملف محفوظ لأول مرة، الجسر بياخد نسخة من آخر حفظ (بيضل آخر 20 نسخة لكل برنامج).
- **وقّف كل شي بأمر واحد:** `stop` بيوقّف الجسر بكل البرامج، و`resume` بيرجّعه. وكل لوحة جوّا البرامج فيها كمان **Stop** و**Resume**.
- **وضع «قراءة بس»:** `mode read-only`، فـ Claude بيقرا ويشوف الصور بلا ما يغيّر شي.
- **برنامج مسكّر عن الجسر:** مثلاً `app photoshop off`.

<details>
<summary><b>أكتر عن الأمان</b></summary>

- **السكربت الحر بدّه موافقتك:** Claude بيشتغل بأدوات البرنامج نفسها أول، والسكربت الحر آخر حل. بتشوف السكربت كامل وبتوافق على كل واحد: بالمحادثة إذا برنامج المحادثة بيقدر يسألك (Claude Code)، أو بنافذة جوّا برنامج Adobe نفسه فيها **Run** و**Cancel** إذا ما بيقدر (متل تبويب Code بـ Claude Desktop). Claude ما بيقدر يجاوب عهالنافذة عنك. وإذا ما بدك ينسألك كل مرة، قول لـ Claude يسمح بالسكربتات: `adobe_scripts` بيسألك مرة وحدة بنفس الطريقة، وبعدها بيحفظ الإذن؛ وبأي وقت فيك تطلب منه يرجّع السؤال أو يسكّر السكربتات نهائياً. وفوق هيك في فحص بيمنع السكربتات يلي بتشغّل أوامر عالجهاز، أو بتمحي أو بتنقل ملفات، أو بتلمس إعدادات الجسر. هالفحص حاجز إضافي، والحماية الحقيقية هي موافقتك.
- **سجل نشاط:** كل دفعة بتنكتب بسجل عندك، و`log` بيعرض آخر شي صار.
- **عالجهاز بس، والرمز ما بينبعت أبداً:** الخادم والإضافة كل واحد بيثبت للتاني إنو معه رمز الربط بلا ما يبعته، فأي برنامج بيعمل حاله «لوحة» ما بيعرف شي. ومجلد الإعدادات ما حدا بيقراه غيرك. بلا تتبّع، ولا حسابات، ولا أي اتصال برّا الجهاز.
- **شو بيغيّر التنصيب، بصراحة:** بيفعّل إذن Adobe للإضافات غير الموقّعة (وهاد بيسمح لكل الإضافات غير الموقّعة، مش بس إلنا)، وبيفعّل خيار السكربتات بـ After Effects، وبيسجّل الجسر عند Claude Code وكل بروفايل بـ Claude Desktop بعد ما ياخد نسخة خاصة ومؤرّخة من إعداداته.
- **لقيت ثغرة أمنية؟** ابعت على security@ihsanalapsi.dev (التفاصيل بـ [SECURITY.md](SECURITY.md)).

</details>

## العربي واللغات من اليمين لليسار

- النص يلي فيه حروف عربية أو فارسية أو أوردو أو عبرية بيصير من اليمين لليسار لحاله، بـ After Effects وPhotoshop وIllustrator، والجمل المخلوطة مع الإنجليزي بيضل ترتيب كلماتها صح.
- أداة `adobe_fonts` بتعرض الخطوط المنصّبة يلي بتكتب عربي، فـ Claude ما بيختار خط بيقطّع الحروف.
- `digits: "arabic"` بيكتب الأرقام هيك: ٠١٢٣٤٥٦٧٨٩.
- الأسماء الإنجليزية بتضل شغّالة لو البرنامج بلغة تانية.

## كيف بيشتغل

</div>

```mermaid
flowchart LR
  A["Claude أو أي أداة MCP"] -- "stdio (MCP)" --> B["خادم الجسر<br/>(Node.js)"]
  B -- "127.0.0.1 + رمز الربط" --> C["إضافة Connect AI<br/>جوّا كل برنامج"]
  C --> D["سكربت البرنامج<br/>(ExtendScript)"]
  B -. "الطريق المباشر:<br/>AppleScript / COM" .-> D
  D --> E["After Effects · Premiere Pro<br/>Photoshop · Illustrator"]
```

<div dir="rtl">

- **الخادم** (`src/core`) بيحكي MCP، وبيمسك اتصال لكل برنامج، وبيشغّل الدفعات ورا بعض.
- **الإضافة** (`panel/`) بتبلّش مع البرنامج، وبتسمع عالجهاز نفسه بس، وبتفحص الرمز وبتصفّ الدفعات، ولوحتها بتعرض آخر الأوامر مع **Stop** و**Resume**.
- **سكربتات البرامج** (`hosts/`) بتشغّل كل دفعة، وبتخلّيها خطوة Undo وحدة وين البرنامج بيسمح، وبترجّعها إذا فشلت.
- **الطريق المباشر** بيوصل لـ Photoshop وIllustrator وAfter Effects بلا الإضافة: AppleScript عالماك وCOM عويندوز.

التفاصيل بـ [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)، وكيف بتزيد برنامج جديد بـ [docs/ADAPTERS.md](docs/ADAPTERS.md).

## الرخصة

رخصة MIT © [إحسان العبسي](https://ihsanalapsi.dev). Adobe وAfter Effects وPremiere Pro وPhotoshop وIllustrator علامات تجارية لـ Adobe، وClaude علامة تجارية لـ Anthropic. هالمشروع مستقل وما إله علاقة رسمية بأي وحدة منهن.

</div>
