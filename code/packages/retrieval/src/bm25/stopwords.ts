import type { Language } from '@rag/shared';

// Stop-word lists per language (architecture.md, Section 5.6), the Snowball lists for Hungarian
// and English. Applied to lower-cased words before stemming; identifiers are never stop words.

const HUNGARIAN = `
a abban ahhoz ahogy ahol aki akik akkor alatt amely amelyek amelyekben amelyeket amelyet amelynek ami amíg amikor
amit amolyan annak arra arról át az azért azok azon azonban azt aztán azután azzal
bár be belül benne csak de e eddig egész egy egyéb egyes egyetlen egyik egyre ehhez ekkor el elég ellen elő
előtt először első emilyen én ennek éppen erre és ez ezek ezen ezért ezt ezzel
fel felé hanem hiszen hogy hogyan igen így ill illetve ilyen ilyenkor ismét itt jó jobban jól
kell kellett keresztül ki kívül között közül legalább legyen lehet lehetett lenne lenni lesz lett
maga magát majd már más másik meg még mellett mely melyek mert mi miért míg mikor milyen minden mindenki
mindent mindig mint mintha mit mivel most nagy nagyobb nagyon ne néha néhány nekem neki nélkül nem nincs
olyan ő ők őket össze ott pedig persze rá s saját sem semmi sok sokat sokkal szemben szerint szinte
számára talán tehát teljes tovább továbbá több úgy ugyanis új újabb újra után utána utolsó
vagy vagyis vagyok valaki valami valamint való van vannak vele vissza viszont volna volt voltak voltam voltunk
`;

const ENGLISH = `
i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself
it its itself they them their theirs themselves what which who whom this that these those am is are was were
be been being have has had having do does did doing would should could ought a an the and but if or because
as until while of at by for with about against between into through during before after above below to from
up down in out on off over under again further then once here there when where why how all any both each few
more most other some such no nor not only own same so than too very s t can will just don now
`;

const lists: Record<Language, Set<string>> = {
  hu: new Set(HUNGARIAN.split(/\s+/u).filter(Boolean)),
  en: new Set(ENGLISH.split(/\s+/u).filter(Boolean))
};

export function isStopWord(word: string, language: Language): boolean {
  return lists[language].has(word);
}
