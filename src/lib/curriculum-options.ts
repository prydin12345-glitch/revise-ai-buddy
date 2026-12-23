// ISO 3166-1 alpha-2 and ISO 639-1 identifiers. Labels come from the browser's
// CLDR data. These are identifiers for the form, never assessment presets.
const countries = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const languages = "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(" ");

const regionNames = new Intl.DisplayNames("en", { type: "region" });
const languageNames = new Intl.DisplayNames("en", { type: "language" });
const labelled = (ids: string[], names: Intl.DisplayNames) =>
  ids.map(id => ({ id, label: names.of(id) ?? id })).sort((a, b) => a.label.localeCompare(b.label));

export const countryOptions = labelled(countries, regionNames);
export const languageOptions = labelled(languages, languageNames);
export const curriculumOptions = [
  { id: "IB", label: "International Baccalaureate (IB)" },
  ...countryOptions,
];

const key = (value: string) => value.trim().normalize("NFC").toLowerCase();
const countryAliases = new Map<string, string>([
  ["uk", "GB"], ["britain", "GB"], ["great britain", "GB"], ["england", "GB"],
  ["usa", "US"], ["united states of america", "US"], ["deutschland", "DE"],
]);
// Recover names from old free-text preferences. Always match a complete label.
for (const locale of ["en", "fr", "es"]) {
  const names = new Intl.DisplayNames(locale, { type: "region" });
  for (const id of countries) {
    const name = names.of(id);
    if (name) countryAliases.set(key(name), id);
  }
}
for (const id of countries) countryAliases.set(key(id), id);

export function countryId(value?: string | null): string | undefined {
  return value ? countryAliases.get(key(value)) : undefined;
}

export function curriculumId(value?: string | null): string | undefined {
  if (!value) return undefined;
  if (["ib", "international / ib", "international baccalaureate", "international baccalaureate (ib)"].includes(key(value))) return "IB";
  return countryId(value);
}

export function normaliseLanguageTag(value?: string | null): string {
  const tag = value?.trim();
  if (!tag || tag.length > 35 || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag)) return "";
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? "";
  } catch {
    return "";
  }
}


export function languageLabel(value: string) {
  const tag = normaliseLanguageTag(value);
  return tag ? languageNames.of(tag) ?? value : value;
}
