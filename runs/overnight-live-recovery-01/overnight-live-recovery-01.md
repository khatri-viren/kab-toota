# Morning report — overnight-live-recovery-01

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `overnight-live-recovery-01`; execution SHA: `7cf3efe71fb134c85c1d395628d656c0160d53b9`
- Started: `2026-12-21T01:29:41.904Z`; ended: `2026-12-21T01:29:59.513Z`; elapsed: 17609 ms
- Cost: 0 microdollars
- Interruptions: 1
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: not_attempted
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 11163 ms

#### Probe results

- `17510f07d12ed3fb09866fec8226cf34cff90339` — **good**
- `17510f07d12ed3fb09866fec8226cf34cff90339` — **good**
- `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef` — **bad**
- `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef` — **bad**
- `11ac71ae426e76a844cdebc1e162f9788e1a680e` — **good**
- `cadf571488967f7bdd8f22fd28037f855bfe9f41` — **bad**
- `d0290c4c7c562c0c498bc5b73c3f180cc83e95bd` — **good**
- `1a244cbbd909a9d2c78f9f1a429e2f462c938fea` — **good**
- `cadf571488967f7bdd8f22fd28037f855bfe9f41` — **bad**
- `1a244cbbd909a9d2c78f9f1a429e2f462c938fea` — **good**
- `38b1448e65f1d4716c3e3ad792ae6ab3aaf487ab` — **good**
- `fe06a16365e100f0422c3409013a3b391c64b489` — **good**
- `1c4187ab31396c1c1695fb957651e315b6a41873` — **bad**
- `b86665dafd1802ceb73a51b5edf23cf81275cdd2` — **good**
- `78eb820ec5464fc4ebc37669dfcd30b281460324` — **good**
- `fc8eb5dfe627dab8aba0677a59b3a24d8c6133ea` — **bad**
- `5a5c1d42fa6a8414a2a0f294744c0cf5248a8ba8` — **good**
- `d170f41c852e838fdf56657c43c353b94eb3243f` — **good**
- `639c94f6061ce5a3abd7d73a195612e38890e478` — **good**
- `932ad33958722548cb8f723b3f95c101e4ffbc01` — **good**
- `bb700c543313602e385fcacd698abc868f086400` — **good**
- `930a485a28548a7e3cbdfca12884e16588559330` — **good**
- `69e2bf39fde44d2faa783cfcbf54f3377b5fadcc` — **bad**
- `619c928eb37a71eb5df9bd27fa2a10b71c46c097` — **bad**

#### History coverage

- Mode: deep; stopped: completed; limits: 20 revisions, 180000 ms
- Revisions: 20; tested 20 (good 14, bad 6, skipped 0, errored 0); untested 0
- Exhaustive: Yes, every revision was judged
- Transition (break): `1a244cbbd909a9d2c78f9f1a429e2f462c938fea` → `cadf571488967f7bdd8f22fd28037f855bfe9f41`; adjacent

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `298a90ef160eedfa4a34488da90be7b5cec881d42df82968a335e7da7dbf46b2`, `bc81d2fb492fd407482e12a2a91323291825272ed8f22f476d601bce37ad1ff4`, `f6d0b600d73d7dcbc2754a016c6cab4dea3efd6ff44f0095f3707fcc90121293`, `8cc7c8d909cc5338586cd2713e0e1b152e3f16d5a1ffb067e75242436903f0bd`, `5cc06c6d1e3e4b30313afdaf1559534a5860622ae59b7c3a8a015fa9887e86b8`, `1de44faf53f24cdb26ca33aaad58d64ca4ef8110302b62e8e5faa2fa18fff4be`, `29bc38430bfb7567c1a26a4855cdb1ad3d4f9ca2c5943a734e49e36ec73198e0`, `4b0551e68f82936c325d0bb83063d0b14501d9e77879f78f33f90b64204534b8`, `f98db1de731a6c077e270a857ce7a4260e15d48e656aed9496bd8e1e8bfce539`, `cae8b5caafeb1583d1a488896cd4cee4b4fa7d1f486100de2bc0991f6751c1fc`, `a72f5fe8932953969668a800fc2763a8f3888cd38e8290f3f11e1cb86ab03f78`, `6616c533f9301369f21089a2e7c20d4126f83cf4a7533d04d456e2bc2fff7092`, `285c98ebccb99ad0e46c9440ca8332ed3cc1b323be995ee18f0a12e6728aff4e`, `14d8e35b9d66cf6078ebc6029ec88ebc36b131cf8bccfa8a622defced640ce89`, `fe9fd8fdefcf33372d1db8c49d3fd35330a503740c37915410fa17ce5d44aaf8`, `ef51dd5216d048538328b72fb24a4bdb56742df5b8a2d24835377505b0f4902e`, `8ef6436c500e66d33fcd0dbc72abc71592c633be6d38410bcb61ea0a6c721cda`, `9ac6ec6ef964ee2769e34444aa5427277e08d302a22e78acc84da901d1db7b83`, `1b3b63817c90a30032a60ff2e976c7f62ac64d319ccefd1c01b0da9370e255b2`, `96ddf5e97bab1a0005d1f42f9033cc3f37657895468e2e8c4a79055d9601673d`, `7f4ea31f595d078f39d7794572e1d6ee534306ddf2b802ca44719e2927be3e42`, `8e32228ffd210e7fa092b509c486a62a3636e00832ccde447285e37609a43301`, `bcbb9a474e289c9b221027b79ff8ae1df89383e07341a46aabe50d7c8f48bb7b`, `7e3a37570279c1294ba74e3ca2284a14126e491005ada0d8b9dab12f53cf585d`, `16a8786981964093a3d83b9001cbd39dd03e753ea156e3cd88ae1c2f296a4152`, `4dd494789855ebf8d6277c00abcc41fcdd3e0577a8cba5ef5ed527f43a8742ea`, `9931a94df158f865ffacb292a6402e1665f8241df403854e878bec3fd4387f0a`, `35eae1a0b67b0f06afda6056d313905eb6d5efce9ae46324b40d6179b71f632b`, `a6364ba24daca3dd7f5752164db813d3be5cc4ed07fe5adab9a4aebd465f73d5`, `27233503ea094ee90de2eea1997442b3adf1a0586749186d229cc26805b66dc4`, `f3eb902dedb11b6c7991186c51c2a75d6a46a912640ec5968a647fa5c438ae5b`, `7c7be172b20ba1cdb682f0a9fea26fa9e4a264c1ee0ddcaa59548c8d85314365`, `19d4e1d5e0bd6dbc54427d06323efc59727a51052edcbd4482dd2aca4fb56eec`, `84806d10b74ca07594781aa2d5f44083abada0627079b766815f5336dd70dfdf`, `fdab21f596c7b72b2189b7a0a2ef2a7eb3eb618340409e280668641d5c04fc95`, `e6b8683cca2de7c75994de39d3e64419047bd797b7181ceb67a372de07009e9d`, `0b7c259a8b5200fe49d28a5f047cf9f3e9fb087801a33b47f6de9b9857141190`, `2f21f965cdbae38dbd44aa9e4c6bc95211e12193e8d06f09f951be2210f7e45e`, `29f849fdb3790b41eb4a2ad13314a22a4631b62117aea93230ef21bdd82760ec`, `464371fcb74d0ff6d12bc691cc81ee3d42da763c7c73c67d3d7fcec723e5f58c`, `56ef77bf1ca346199db3ad235b5875b7805c6c70ef1cdcc433164871aa502c69`, `8daae42a6e62125881ca29654373de01d1f3a55e71153134810b6ce86e49bf87`, `39ee44bb95610a96f0977e22918b924c4db7f7805109c55224cbe3a3065dd35e`, `1f22e54b7e70ecdbb91ead9f01baf15ee36828e72590cd93f187b15245f1520e`, `62fc1dc5d116add01e4dcedc23e145d5c227b0c497ced20f9b629679d3af4429`, `f33bb74e711edc3f11a10df0b2cc68dd37db6167c6a89b15636b7b1a7d6d899c`, `8b5496338b8d1406ca1577fb1509b2a89801d46f011716da9bdfe94e2387f810`, `5ce34e7600155c577935bcea5d73638e76b5dfa0d31cfd826670c2a087a5ec7a`
- Risks: None recorded
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
