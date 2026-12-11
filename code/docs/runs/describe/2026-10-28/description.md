# Description of docs/questions/question-set-2026-10-28.jsonl

30 pairs (60 answerable questions), 20 refusal questions, 10 personal-form questions.

## Source cap

The evaluation pairs rest on 13 distinct documents (two language versions counting as one); the largest number of evaluation pairs from one of them is 4 (cap 4).

| Document | Pairs |
|---|---|
| golyaknak-2026-osz.html | 4 (P28, P29, P30, SQ5) |
| hkr-hu.pdf | 3 (P22, P23, P24) |
| szakdolgozat-tajekoztato-hu.pdf | 3 (P25, P26, P27) |
| tanev-rendje-2026-2027-2.pdf | 3 (P15, P16, P17) |
| tanterv-minf-bsc-nappali-f.pdf | 3 (P09, P13, P14) |
| tanterv-minf-bsc-nappali-f.xlsx | 3 (P09, P13, P14) |
| ekvivalencia-e-f.pdf | 2 (P07, P08) |
| tanev-rendje-2026-2027-1.pdf | 2 (P15, P18) |
| SUB:NBXSS1HBNF | 1 (P10) |
| SUB:NKXAB1HBNF | 1 (P11) |
| SUB:NKXOR1HBNF | 1 (P12) |
| szakmai-gyakorlat.html | 1 (P21) |
| tanulmanyi-ugyek.html | 1 (P20) |

## Documents per question

Median 2.0, largest 2; 34 of 60 answerable questions mark units in more than one document version (alternative groups included).

## Stem overlap of question and answer

Median share of the question's stems found in its best group of units: 0.14 over all answerable questions, 0.24 where a group lies in the question's language, 0.00 where none does.

## Chunk configurations

| Configuration | Chunks | Median tokens | Chunks per budget | Units no single chunk holds |
|---|---|---|---|---|
| fixed-256-64 | 2147 | 256 | 11 | 6 of 162 |
| fixed-384-0 | 1053 | 384 | 7 | 22 of 162 |
| fixed-512-64 | 899 | 512 | 5 | 4 of 162 |
| semantic-512 | 2424 | 122 | 24 | 0 of 162 |
| structure-512-64 | 1464 | 280 | 10 | 0 of 162 |
