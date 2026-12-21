# Morning report — smoke21-01

## Actions and totals

- Cases: 5; ready for review: 0
- Run: `smoke21-01`; execution SHA: `b366034ddc57a35a89537ac8525233af05f1820c`
- Started: `2026-12-20T16:38:34.270Z`; ended: `2026-12-20T16:51:20.659Z`; elapsed: 766389 ms
- Cost: Unknown (not reported)
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### js-yaml-load-leading-blank-lines

- Verdict: identified
- Decision: not_attempted
- Interval: good `8a73181030e075b208c8f4065a4888a786365ae2` → bad `c50f9936bd1e99d64a54d30400e377f4fda401c5`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 12421 ms

#### Probe results

- `8a73181030e075b208c8f4065a4888a786365ae2` — **good**
- `8a73181030e075b208c8f4065a4888a786365ae2` — **good**
- `c50f9936bd1e99d64a54d30400e377f4fda401c5` — **bad**
- `c50f9936bd1e99d64a54d30400e377f4fda401c5` — **bad**
- `e956f91c1795a16ad771a23e4910a4e774a60ec5` — **good**
- `b1a453737b492623701c8ea7061556623a8e9b10` — **bad**
- `<redacted-parent>` — **good**
- `b9c93e2328702b0a58bee255789300f27c1d550b` — **bad**
- `<redacted-culprit>` — **bad**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `ad218842927bba07dd784ad61324ae619bce91d2` — **bad**
- `65ad3b36eae88b9525991b595725896e2a1973da` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `4d78fbf8acba5d289136b15da7573a4fe18373ab122e08d889c720b7f6ce89b9`, `0668395742aa29e471ce73a108129ed959172ff21bf5c824bcec29b668c4289a`, `b98d482e96b6a4b457c360331a8c88aca3dbb7e736254246704eae63e21e7463`, `0c48cd46efb63d68120ba76f7d3fcb09626b183fbda005cac0f940b4cc7e0684`, `f81e8632156c4ca5648094902d49a6fe9c505a922781147b63f3d07b45ead98e`, `9c7d457d782416cd5dbbbf455e0562f67007351a2d8bfc39250e9437e0c0bf60`, `5b4e107a04a74c03e0506dadcaf977f19478850799689a9a4ba4f2e5ebf02009`, `983b44bc66095cb783ea95312245cac64736aa1f14799f288f9f1c46f9a9ddbd`, `6e4a458b2ab146dbf741b2afa7b93c42bcd2cf4f14b50943f23998c70b61db0a`, `738ebc903c72eda4d07fb4ad033c3b7f3ea56ac8da38adf126082eb75d1756c6`, `4be1f21ad8132a721c9167fcbbe42d86097d3e6c44f49010b7682c1b7b71d301`, `1a075afb16f3c2153681441283304dc9f679ca9968b07d2aa0ed24ddb75c94fd`, `4008f5a57559d493f9f48b0f9eb7c9b22a04594543e5ffba317ba0d0ee69176a`, `9e65466919be59d2f16c314cac6884c75f2ac1b705eecd984cf92b33dcfb2055`, `cb32e2aa95c1f4feeebd694aafd2a4ad6f8a800f073f737777484a20d506a6f9`, `67b90ec8b2fe61695e7d9e5a292db795768b1abc0ea5fb070050a015f5742425`, `5ca952a33404fe2bb2047f9a053ef8f0de40fc818a2cfb29e9ccacd6ec56a1e9`, `b35d2c628988e8ebd2d3942e7958db2ba169bfcdb44a6949ac63cba966620f5b`, `6dc2b9f54a99b7f4b30ee262b789d792b6f3a35937ec68c2594c07dba0a64459`, `c266944cd0c82c77a15aa713179f94a87226571e012d4b9cac8f641672b84dde`, `00cd367cbe465813ba1ef32d1a1031b34f01563fefc8b92f2cc4bbdb770c9b4a`, `5b8cfb36cf4e7d81b327207f486acffea6470eeef29390822fd34bef65095849`, `da8208c52db2c3b0b10c86b419eca93ca971aa109082fd036a09ce412037afd7`, `8bd81a66690cd55a85311a77834927e47e12530a482842e7c7f83d25bbd99485`, `2e0e8f81b3e8cb5f75dc931964d2f92cfb873e8402871cfea55d887e03a7f051`, `0276184e2d95f47695961d932b33f82ff6ddf76ea31a14754db6e6b9c7eb9cd9`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: needs_work
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 6764 ms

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
- `1c4187ab31396c1c1695fb957651e315b6a41873` — **bad**
- `fc8eb5dfe627dab8aba0677a59b3a24d8c6133ea` — **bad**

#### Patch references

- Attempt 2; test `test-a2-540c634c900bace2` (SHA-256 `540c634c900bace2aff48efae976782ea2630b93fdde6a6e2ddb15b3a125e827`); implementation `impl-a2-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `ba9fd46deb67b7e54482094e481c030a0a1b5c75590ca013e9290fbad553f2a9`, `9e0140f2c936beb9171bd6d0676c0ca741838d9ee63165012b58a6ce5714ffae`, `9b3fc7176581ae2370973bf03cd35440bbe557677ac6e6d53d53e1aac066e0c3`, `23bed17f31f4ef81e13d3510d5c7ecd63548218c6e8b2491ed6785efa717ec38`, `25765ef0ee8921e126cbec9fdd41dea53f54d1e0dacc2b9c6683c98eeb4e7b07`, `158873472c807b3e805af793e5e8d4dee8864885c97d981bc782366455cf0aa3`, `a86f416727fb7b67bdfc4a1b4bcd6b7bed0452697a20c710e91b3baf65375512`, `53d1464b458fbdce0a9bade1f553c03fe332ec96ef73cbdca05d0924d20120ba`, `b135306893e2c19dd3382c387e674422dc4932cf20ce067fcdc4fcf0f13d126a`, `bb2fe7648f81fd1fbb0d37d9a83f67b97753f9ad8498801e09bef3fc8cd74a62`, `aa2ecb48537f117a36b955bcd4e624e4716e7eea76429e7a6799de64fed2facd`, `36c7c4de443d109c7c2799bd1bc37d037047cb89bcf16d6d8ce51422fa5359c6`, `30e3b348a62f60112b7c886f054b42d8e857fcfe653dd44544e2fa203c52c37d`, `4804aa6ba7844b24a97a3200c8808fb495f3ebcd7c59f68288603cece689263e`, `93fae1baf0ddf0bda347d416713a9d8df28deb659dd149b1a0ddc5e726d03408`, `58d9f4826ac4f8de766a41936571dcb772d48932b06125b488198797923cba91`, `68ddee49ab9155bd279e77f17448cf952c85cec888c4a45fb4ad097a84428af7`, `50af4e74267235237796bc9b754040ac0da2fe3b64b3fa215a0bb5ea910afcd0`, `4a080f27cda49d26a3e827413dddf1d8923492660d905b26507a800979807bb0`, `7f98c6cdd08e755c09c2087bb0899edd83ce84ba0f29bd76360d31110873ec40`, `8029cf3986d6090ff4d3d9cf1528a94bf62a2a5ad0dddd8fd3b6a61e1c669730`, `7b3da47021057186214a7c4a08ebe6540dd6f5e8dbdaa682ea8cfdc97baa74c4`, `527f530ab8ba70f91e9b2c27b5af8de3a151392ee7c834535adc60003182c126`, `fab8d6b4729a3e0b24ba3245070b671bbcd5a7a19760f19c7380ee067a49662b`, `test-a2-540c634c900bace2`, `impl-a2-4a724237dd1fa763`, `d7373bca5b7b12b797131c65787b795ea6df3b86d6e39fcac7a005589957cb4d`, `9ce52c0e08717ae81880d7bfa35847c9f7df1a554beff1d774159b981379130c`, `fab032da0351149b696131d7e92992d58cd23d257b15a22257a2b89605eeed7e`, `c9d303a409f2340f193a9d6e687205d507d50d4e1997cdf2923bd429f83495c9`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### underscore-shuffle-string

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 7809 ms

#### Probe results

- `e4743ab712b8ab42ad4ccb48b155034d02394e4d` — **good**
- `e4743ab712b8ab42ad4ccb48b155034d02394e4d` — **good**
- `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7` — **bad**
- `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7` — **bad**
- `2c41dbcaef05691584e4c02a396211697483066c` — **bad**
- `b352144a0fa2d59a27dde6b3a47f989989f0e6c6` — **bad**
- `f0f1210daa75c0c41bcaf1dcfdb5202b3e48988b` — **bad**
- `26a76e419fefe08f3b7b61b9d9109f4df1921a38` — **good**
- `20f1cc4750c1288a9784ed02c74b6f139c3da723` — **bad**
- `99fd23e9a35d64a0307352573793d8dd91e874fc` — **good**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `19b1e463c63b271e0eb64f83f24855cdfa216c07` — **bad**
- `9f2fcbb171f6babcb0b83c32b902b02f22dfb355` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `1a06817a1a36d66b3f919c78955c32e592b647bca1c171c91ed47ca215d0fa26`, `5c97e82887e7ed3aaf97c7379f0843b6e0ea1ca690183ddcdd76e51067b14d24`, `6433ebe0c7ce117ee3beb76b767b832551215e96dca381b329942cb98f150686`, `f1ea3a134de5641a200e405a7d46d16235425895d9f8b8a26949bba442185343`, `050c1d20fecf864405fa5a1b6691457b2e8298b11391251d0dc6245b4ec4179f`, `6fb80114e20abdfc96174127bfd35bc10bc373c800802b59b2bda340c4d5b0b4`, `a01198006362eee781cf3eaf17c9154c41902c7a0d7045b89f261c63caf206d3`, `48311cf2fdf326333dc049d20f2094c841431a8cbaa5528ddf1e57d1d1495bea`, `d5b98f622a67eb1f7f4a9e013724176f631babd0a79238d34db90dc9ef2c30b5`, `a39d832b382727d4833609493bac4ef432816801bd2c05ee0ddcb34dd551ba81`, `5359186d66b1b9b31f097aca63f0bd5e463ec8913d8be227cab9d47469bedc56`, `25eace521c63a44423feb1b73497a6be8c427b7d30e4758a4eec00e0f9a6e95b`, `0ece5059d967870329bae66fa9ffebae50f433175e6255ebf6a570b76d0041fa`, `39786a26254a80e818915a1d9b61cc4c48353418fefd9db6f2a93bd545f36d25`, `ee3c8a279aea72fce64be76f43fe8919a0ae2ca2e5517da37af6b36d6798641f`, `e9264518d40f60ff0d17246fb886898ce689dcee2efac5a5c9edd2b231473d5c`, `a9227be2663de332cab58a44a73df497a1af6a0b5cceddc501fd27c452679d8f`, `41cfd5d20e603d8547b75b468cfe7b1d8e940cae823239a66ec0829611b4f59c`, `3e1977fa4fcd378a62fcdca8220ba5a1f8f7832d7c06aea031f1a389567a26ba`, `65b524a5408603c6815a6fbb6368e0b2c68d97561e0ce4623cf33234fc858ed0`, `b59aaf55bbe43d86a79ed514d299dab3f2350e6258853e704b726ca894b576c9`, `52da182e712f8fe128a246de8e3649e8a77cecd0f2fd98cbfc84d983def8481b`, `f00e9f9111ed1be26a47b87ef97ce6c597b0856b9c8acaefb71b26c17aa81c60`, `7e8a2da359294ca1490e12b24617849521f949f7a128dc98404b5619923b051b`, `1feb1d8db2fb4e4a4bc35dbebed48dcbfd2c577fe838f9bf662a6b9c931de5ab`, `46d2ec8bbd2dc6dfb5eb97ea1836143b463c654b4fba6ae7c6280a80a16578ca`, `18095d81068b5ba61ae560fbb8ff37c1373de55a68979e8e15b38266d30dc193`, `a86dfd294f39fddbb0c18eb958abbd5424a0a7a29a12130e7d114beb60884bf5`, `f4cc4025a698e2c773389f928712b2460a275f2053c0d080ea97a6e1194809a8`, `62c08c7367262179c236300627e9eb30d42eebe9c11c462cc6f35ed5f1713042`, `3c2f6a35307abd6cbbd534cea76a2b9d0b44bff4e57d501f0b3a6a9c3e3f1510`, `dcb19f0f21ed61451f978509f531bafc82b44400c166637e6b6b81be1ff6f37e`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### threejs-extrude-missing-caps

- Verdict: identified
- Decision: not_attempted
- Interval: good `c6620cee323838ead14035b37008f401edbc2ea1` → bad `f230fe9147bfbf9c689a8d62b72d757395a513c9`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 484055 ms

#### Probe results

- `c6620cee323838ead14035b37008f401edbc2ea1` — **good**
- `c6620cee323838ead14035b37008f401edbc2ea1` — **good**
- `f230fe9147bfbf9c689a8d62b72d757395a513c9` — **bad**
- `f230fe9147bfbf9c689a8d62b72d757395a513c9` — **bad**
- `a94801e04ef5f95f3ac94bd06c9d0d531f06d1ca` — **good**
- `ba6fa5aac42402a22ac4f6ae235f79022c5087d9` — **good**
- `<redacted-culprit>` — **bad**
- `b0805c2a0fd46c137d605ba098bc2b17d507b46f` — **good**
- `1ff22688cb6e80a135c3c91458d3d203fada4e85` — **good**
- `35b0fbc461520006769514eece8c3b371a79257c` — **good**
- `<redacted-parent>` — **good**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `2b13ed63c66507f0f28cbd115cde6a907b37d5fb` — **bad**
- `7d5abde86b69740d4e1ecc6b0c2a34cf17f33735` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `60fa769bf11626e7579712a9d0f456b4a075506f0ff7b9464fbe6985a253c9bd`, `64a272c7637601db90f6e4c106c7d76b19f9dec8abf6c37755c938ddfc56ea5d`, `b9d09eeba1a447e6ff57ac14841a6a00c56162381e66211280ae3c8eff3ff1e7`, `2c4ff8dae839277a0d2a2d9cb07d7a9bb0dca9c2725dcd914225787339365ec2`, `42d13d88a79d45e4193d04c301e6baaed8142e35ea783407d155c280804f8057`, `23059a1e482a5651440de1a86d1ba48cdc0c614158751452b8913ec08131622d`, `4584b83b81250eb1ecaa9d90409b64dbd51a65ada4fadece923a1f9e7b85f098`, `369d7beee46dd1cff568657de49661f1d925ceb5139f24ca0d64b2164a4e2ecb`, `82c52656acdc59341c20077778a87268da8c2f9e723933ba53ca66066de3570c`, `a6f3d5580842712973e5778b98c248333ecb647c9a92ae89d7db901b0bad9160`, `29294dede57e80490264caae3f80150e5b4aa26a5670a7a06f8d238ce480c5e3`, `d2ddec45ab04cefca707bf3901b42a4cd3b637a4abcaeb5c160de3976cbedd79`, `974e681edb3fd9a32fa5591d5d78afc37f87a9f193474e988a72cac43d1b05cb`, `5fec6a0d0031576e6b2a27a19eeee91d4739faa3d7dde613a4175abfefbc09df`, `8a46e6b62ebe7361a9ed4ac24cdcc49ec7aac01763b2b14a4f34e6ff686f4269`, `08c1ae46721799db9c475a920c25b2407cedb1fd6ca3fdc950f494a25ed28718`, `aa1a251e363c41d8611ac1bc2922ae775118411bad6511cfadf2802ba48317d4`, `1ef446a5231eea6e2df31bbfae0507791328c980ffeff37ddaa270756055580c`, `c669cf14e6896d8bc56923ba9af63f8b50d87bc01346c82cf50b46b723dfee26`, `1a47022cfe321590247f57dcddf73a5ae982b01d8a51f224e8cdc18df9a1b5ff`, `1bfc124737ceaed8491eff10875d662fcad22e56e73aada6341abef7a60dd637`, `81edbd44a4b5aea69e375bd038139e1ed8ca0e4877280aa4e2e1a5467978726a`, `7615b91c07d53be87bcf867493ae83bea6422daccb857a116c06ed2f8e6de235`, `c964321c76e9495f998cb236f087b3c2ddd5092b3920fd0cd7d30048132dc682`, `6bb1e6cd0fa6314f6f83d5fed6c7f1e45f47e38436ac5f0c22c4520ac6c1f51a`, `55cfa8d19769eccda6af74461d13b1122677420b3981e6382ff170dd3fbadd30`, `cab9bb85f5d1d5f2e1673026773b59e979974439e02c7fa54672b7736fb2c440`, `c13d9aceb8f8ad585d5e4dfb05a9c727036240fbab24734a2f9904baab8a2f58`, `2e3b69d4a83fefcf18d0663fe302c292b11a9d9b743ca7189344873ff723b72b`, `53bae058aae92d3dd25362bbe898d817aa64f9441fef701a92cecef6e64dd884`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### luxon-duration-minus

- Verdict: identified
- Decision: not_attempted
- Interval: good `88959de69002626ce506aefd3783d150d185f0b2` → bad `9575754ac190cf7bed5776b02f5616d549a6b112`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 170023 ms

#### Probe results

- `88959de69002626ce506aefd3783d150d185f0b2` — **good**
- `88959de69002626ce506aefd3783d150d185f0b2` — **good**
- `9575754ac190cf7bed5776b02f5616d549a6b112` — **bad**
- `9575754ac190cf7bed5776b02f5616d549a6b112` — **bad**
- `75115a4acfc429a1ec50c31a69cabc2202b7c8fa` — **good**
- `f06788b9b26aa719f93ae4708f6eb3ab7352b0b0` — **bad**
- `<redacted-parent>` — **good**
- `<redacted-culprit>` — **bad**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `8eb92073378960802a3d300349f42881abc30d69` — **bad**
- `875eeaa956d55353ad1c101d2a5f96610645cc12` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `8d2bfb5f6bd334f000e9e221121a1458eafa11aa8a4fc78a74bf3718ddd38673`, `2b75672cb139cb40fdc09d5572245761db56f26b42c2c407ca18efbd8cf1d521`, `e1ca29e4fff5825ace117a809ff3d0937fa0b1cbecd58c719a853d746fd2aeef`, `d2ab4087f61fd4f4c34aecf3f16722fcc7c85109ee810ba3e1f4e18c25ec5064`, `c3a6160f60c696f3cb204720a77eade25f08dc1c9badcd4a6905dc91869cae79`, `de1c055e96d309709787dcba0594cced53f0323082ceb9361237ca1c7239b8eb`, `67c1e8d34103eef408ded3e8a81b5a22b5756c5dbd15c7f25c68d8d5794d4c42`, `601e281f3e0b06d565b24866ec375a8fe988ca34815bb25fb8ee0e2c71a7c497`, `aeef28d42a6351e1eeb2f4cdd748c586146811184171ca59237d52ae779fe374`, `82ee65336ea5009240d3fd48cfd6aa996e1bea3091efac438432ace0957be220`, `e43ee94ad8e7e1c17fe4c8af66a8c87e71feacff74704a94ab93d4c0e0f735bd`, `9c8583da4b7175969b7f0ee917558394b677aa26f8203fdbea29b73b3d11f96e`, `5b9c8ba26adb09e467328e394634f500c6c6547a06abe146182b0047e1f0e0c6`, `8a409e6847208e534480e516b9a6e72dd783dd8dd84b4a1d9c4ab50a9bfb1872`, `51489da4a05a0a651abf73f621ad3344d78e4a906e577c7d5d8a5ad1d125d3cf`, `b0b98cc002f0f855d1225fa3461b6d8ce7f551f026668147223311877642580b`, `226f4a2998bc9945e0b588ec8807f1d862271d01475462ff8d9e506a8d43235a`, `b366da6c0716e8a4f1a487ce9c2b0d0066c789c25cddf52a2b13dd32a37823d1`, `452d9c74532147323e9281ec1d931b6e8223572e5571f5087465c0ec83e3b8a9`, `b1c997c97a8ef75c41fb64cb38cd144ac526cfcefd0d63fc984673b0eeffb8bc`, `60b631936e8f3ada2b99f5efe02183a1ccff66b3a16fee471063bfd80a22355e`, `b84ee57e36f9fdd41f0a7e5ce5c97b2511daa10af060bb7e1fad7a75c7781534`, `b015794fdc53c77a35925a765e7d148d4780c78f51f2493c0a2245bfe2c4bc5e`, `d2d2cf382e48833cc41cd74a8ec31b8026dcc32a5fd4029d36771dafd5772f79`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
