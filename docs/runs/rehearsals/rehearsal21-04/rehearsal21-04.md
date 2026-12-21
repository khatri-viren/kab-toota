# Morning report — rehearsal21-04

## Actions and totals

- Cases: 6; ready for review: 0
- Run: `rehearsal21-04`; execution SHA: `3853e948bddc0245643c75062c71db3c115e5e7a`
- Started: `2026-12-20T17:38:44.278Z`; ended: `2026-12-20T18:01:05.882Z`; elapsed: 1341604 ms
- Cost: Unknown (not reported)
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### js-yaml-load-leading-blank-lines

- Verdict: identified
- Decision: needs_work
- Interval: good `8a73181030e075b208c8f4065a4888a786365ae2` → bad `c50f9936bd1e99d64a54d30400e377f4fda401c5`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 8015 ms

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

- Attempt 2; test `test-a2-20e1a4725718c593` (SHA-256 `20e1a4725718c5937b92973a9539877d954be4264ec4712bb2e24cf599995335`); implementation `impl-a2-82cc6a33a9fb1fbe` (SHA-256 `82cc6a33a9fb1fbef529d34040ebeb82cab847398d7e08c0ef5dddec80101cad`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `b19c1890ff9ddfccebdc005fb6fd20fedb3a39bac0f28491bed2b94cd0b518d6`, `2fe28dd4ca0d1d9e699a0f41f456ce0f24764bbe0dea7b6e5d069a25447fb48c`, `d732f4ee2950964ac19e83bfbd73062d83be070a13b2e6282aac07cca93c80d2`, `782b960cbad80a187aa26f108b76c8928889ba21ca00265279c9527f2efe1585`, `aef558b00d741ac41d7d56f37cc2cbaffb2d84a68beecf301ebc2e08a9070a68`, `acf3ee434978f735c1a96644158d24eac418fe9d89e0c1c1aa8f1bb4a325e680`, `cf0c14a71477021aa3fde4b21118a510a23652ad82b949ba7400e7d3dcfe86d9`, `bdd6d6595454edf5b8c64349b76852746d7d42ad390d99019b003968ce2cdcc2`, `80361863fbb96f3d2df84e7bc55dd42102dd9c6b148810b25fc83e299adc8a4d`, `762218dec7dd825c5d14fa8da37b8243ad286c039f05013d2c2268e8504643ab`, `8a2703915ede19116567eff21db668ce7879fa2b308e364b671831d05ce748e0`, `4b412386a6c8862d8d5efab7abf470dfab42b6ea7eff76fe922eec06770f4d9e`, `ed173a471f97a520e8e5ad726cba0b84f7fff56b13685d63c4ff4e9bd5437ee3`, `f261a5bd18afdd94f0f54b73fbdb380804bb9cf9062a239aa41995866450a6a6`, `3ce81f4fdb91ba9691f336d81beb030fa1b4edeeefad54c4044a99f8a87892fc`, `80aa8c9c15674abae779932db9543a9092ecd871aba73c369edfa9f7843bc075`, `53378349027778d5232484ccc584d79dc0cc563e3e9deead6493264737c17126`, `093671d2051720fb959728fcbe1dc698e617bc381ff9589f2cf1399045407025`, `984903a9c33554ad3b8d4f8f906de89c70bd87b9b9e9a2eb9ab8b6d949750100`, `6231c907414ee2526955aa4168e165ed3ed1cf79c75a8a481750696828015ff8`, `39c37d10edc11df04eb0f6548549f3b216e933aecdf0018674d824b42db5aab4`, `5b4dabc76ede4f3793d0d2ba0a5d8d73e276545609ac22788157d1961723b929`, `74f43cf63e7ed695cfc03698ae0e4d26ee3ff921627a7c56230ea1bc03b98692`, `e3d8c6a68e5f24885366cc879a7e4d411258e26c92db542414b05994f6d49388`, `ebba6183d8427bbe9a8dbee8a057b6fdd17358c0df45d4a4eea933179318e31a`, `97770c858f3f2ae5b5b231ef642bb213f540dd6242d7e53a746ac827c25e85fe`, `test-a2-20e1a4725718c593`, `impl-a2-82cc6a33a9fb1fbe`, `c60ffcc2bada4fba73da9058f265c461719f26dd1eb4c019fb1d3d29162519eb`, `479932f69923768783c5319ae292de3cc0477bc0ac452a6141abe502a74d5993`, `e9fcddc9faed9024acb1721986550b02b1e09d4c20e30dd2ab580bd3a7bb3f2b`, `71a22729b21060ef27822b6a87337ec40af69038e43bf6f13ceb4f0fdae32718`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: needs_work
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 5126 ms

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

- Attempt 2; test `test-a2-1bb67b03f79db3a4` (SHA-256 `1bb67b03f79db3a4581714cae9adbbc426fc89a5a1a0aa41ad56914c688dad7f`); implementation `impl-a2-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `0dc0b0af73990b64353bed196fe5f7be0a2dbe7b13d183b23bfbc49a96448159`, `f744932afbdeb75efb9b9cf77c6e059f8757fb488c25966d4bbb5e1e62ea973d`, `f6d0b600d73d7dcbc2754a016c6cab4dea3efd6ff44f0095f3707fcc90121293`, `0d66345deaa3ab341db05dd5d3975c039e1cd0f7d607e5e507919c27a4108960`, `d1d02d235756eff8624643bc5487a3e060cdde12a30119cb571efe7780c2b156`, `00181f9f6fce709a6c888a8931f259f28922ab650a0bf351c1f68b56b667ad2d`, `d35f738d857043b01edfbfc64cdd39f21d59fdcd0754445c4a3358b647fdec78`, `5f8e7f14cba7a2b5ed3642f9fc53ba5a069095c508577e338429acd750b67208`, `1d8dfceb92edaacdfa03d9032cb1530ca630129c505cf3c2a076312fbbc77b40`, `9c1f54422ee15950ba448d9e5d4495347c463ea5d66838c457dff845bebb635a`, `91431e7d0c9ce32ce24bce5eda647c6cd68a94a799ab2cfad033436f3e8a0358`, `f13a49a09d502934aeef31e9a6c89a474d6c5463916d8211ca6976443d507924`, `c303d1971a02f716d18f3f67237a56fdb79dc6b339697f7385972391a156b9c8`, `6bb5b8e287b6e735deaf5c1845a6ed94193376bc9389e4a861163bd3c0e94945`, `cda55846b8d8eab706dcb2376fdb8e2a3bc7108bc094ae10704a495c8d58b802`, `3aabf5b853e4de30d6414acfed77cee36e09e7ee30a22ab7d41c69392a24299a`, `9c49a3d5af65db11973c4ab27d067f7d7611eed26fab42773cd0951b74025d87`, `68fe6b6b07ae47a2363242f57643d28bd12ab6ded72e95f9240cf656d590c024`, `138e0658692854c0849c587518b4d74b6bfe09e1031a560b951efdba1fa07b1a`, `7f2a4c3d7969ee5f3667495e01647ca92681d7823529dd8e3d8fc5f997bd9897`, `16a8786981964093a3d83b9001cbd39dd03e753ea156e3cd88ae1c2f296a4152`, `3f82191ddb28977f4174ef945e30c6d7f78f54c54ec7ed13ba545c3f75c3b61c`, `7861763243beba55f880f8b4b4c586efeffa8922b76998fcf2e2bb5f20aba54d`, `8451088676ae88538265dd2ca7d679f70e14f62e36c2fe4bd04d49b9ecb785d6`, `test-a2-1bb67b03f79db3a4`, `impl-a2-4a724237dd1fa763`, `62b2d6e5564df0fc76ebef792669d9d0d20cb66698bcd252174734397330a238`, `bd3b4c4e8280dae437f442a742a0db650202be9e4a845d1edfb4e772c3409e11`, `2aada8e80db25e5964a3e436678e74585fe2f5544732850f33c182b976d02073`, `582b96559ad4af84b51e6fe744f64a8dd79b74a9660ccb4e00711a8fa0437781`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### underscore-shuffle-string

- Verdict: identified
- Decision: needs_work
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 6562 ms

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

- Attempt 2; test `test-a2-8ca6a0556dbb808c` (SHA-256 `8ca6a0556dbb808ce1100197bdcf6e416dc5a23c894b1cf5dbb3fc26be927a36`); implementation `impl-a2-409f628c0a961d42` (SHA-256 `409f628c0a961d421bf1a05a0ff9629ec36296789d5da678cfbaa6fe30d1bb06`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `3db46e11d867c74414738bef0ce8b53897f986500715a93e413c973e0b094256`, `579e3d44954dcdbd903024adccd93ce40c6f17b488bac88ffa97f0b5b45600b7`, `126b7c62dd62c11e5c251f83c90b809cfbd6a77b3ffe40cb6fbdd8ffdac452b7`, `ee96a6524921d75e01ca267889d633e16bebad0636e03ad9b82a915f2ae0f8e4`, `6d44f18302005fd8ee341890eb9faa259c8bd273d2512a11e160681a8aec5a9f`, `92dfb9a0ab038d3bff3b5990a5a3f722d1f198f964b725f75299f3f2aceaeb53`, `93bf4c43fa19093f14d59be931332eb702c43170bbb91d16ad8f97dbf81098e3`, `b7ea396f148a275cb041a39b94d1ff7cb0a3c444ff9dde72810961c0250dc2ff`, `690f521771c90433c4860d09e1dc592d4fcc8e04135a4b8b3ff935c4768c3e99`, `0d61afe5b61ee6ef54b570a4f75fc867f5a549518e8aba3b15aeb726da9f6fae`, `724986fcb3f6e56bb03d3d223dfc9b2a663748a8cf198da53828a84d10b819f4`, `9e7775f347c3e3336242f5d7314bea7c26570f31842e94ffed75a32256d45cbd`, `7ae2a276134bc759611236f2e9717e5f5d86b88aa421a9bc107c519b2dff986e`, `dd09a2fe3fe945b04540a9562d9df4455e1b9b7121bfc0d77ce7471fc5229689`, `75eda4bee0bba94f9eb6f28c5b48f2c1a41b692e3daadcc080e99b6f4f142eda`, `859c34890a596f861d97a5c8e9186eeddb84c6f3af8ce867abba35364c15702f`, `9b8432ec2fb91e70b2870495465724f218f4bb6c8b13822ab481cb077e417a11`, `d890dfa86ecb84628f23c8d5715885bc3f0121dd4902c754ea81acc4fc153e20`, `ea71f8c1fab152fc8a4f90b1141b5e8b9a943b8968934844002b0e7b6afefb96`, `c1cfb91d93dba71b12409a87f635b10976f47611569c39fe3a84661daa1fcc41`, `cac201cebb9ca11c57985c0cf7fda53e3132dbe0cd77c63ccbcf8f9e10ca8b47`, `14b4c9b8eea5b4218af6f59030d6439c4cd9bcc818524102b8ad591998b094c7`, `2d2cb4af4d5a1e68202c907dd0f415ed37a5134a3b589bcbed0710065bc13fdc`, `2b1b6498ba16cd61d8793e931df1e95407d297aa8db02188a660693a689b1b05`, `adb020b6d34ee35d03bb67a8472802faa47013888b57b249620fe855458f014a`, `9e2c5f69d2375a0e7a64a54be5cac0c747e0434d39be8c8a7508e8e59d03141b`, `e158f363e44902d0db8230ad042bd18dae992ea092530e3758828c678b5cb814`, `d9c342828b9b91ede298816478570472dc71bad51a5e516e5787f067ea91841b`, `f54e0e3e887b5a46ec6e7312eb51131b35135fceb77090d5ddca7ee076d4aad3`, `8fda89f3c4e09ff6df6d1d51708700d350f75beb4e2105b4dc20e0c0ef4c977d`, `56ae3c40ccfc9214e2bb5e150afab03bbb590fb4de1810966642d11f5ec5db83`, `34d8778395c94e9aa624199ef2c8f5a91206f67ad86aad23a38125592f59fe03`, `test-a2-8ca6a0556dbb808c`, `impl-a2-409f628c0a961d42`, `266ee14bf2980765dfa5ffe96494efaf80f6947245f1845afa2b8254c16950a1`, `76b8af04543fad8f628fcc4635b551cf6f860bb2475ef8b5f1f01e62a6ce5464`, `5ca73d345ca62453d49184529af7708535cf96f99a8722142765a90ec0c6de24`, `98dea939cf8579e35d72261ea35234c6cebd6335f01576973ebb6ea515ecf5e6`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### threejs-extrude-missing-caps

- Verdict: identified
- Decision: needs_work
- Interval: good `c6620cee323838ead14035b37008f401edbc2ea1` → bad `f230fe9147bfbf9c689a8d62b72d757395a513c9`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 423395 ms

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

- Attempt 2; test `test-a2-88826425df7282f6` (SHA-256 `88826425df7282f6914dc10a85cbc3dc46904fff3adfacffdc0bd7c0292bbaf0`); implementation `impl-a2-b371872bdb7af4ad` (SHA-256 `b371872bdb7af4ada76ccab95c59f220568d3d1dab1ac2167e59900d8cfd3eb7`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `5cf048166bae06dc5d71011645d372563c4f3fbc01e797d3bb4098a65b809727`, `8c1719004646fe5a541a652cf518ad9adde19959039c0faeb2d8085441814468`, `3961ba3429c3d0bd65379da514aa204aa3bc6ce63b4249e2da64e470dc142356`, `7181239d458a3453dc13b2631fdb1f1953b89f5933183e067d0deb78ce0d8489`, `e43c9310ab5a12ea3dfebfa6f2b6f46246e9207da2245d1a3ecd3b79426b64bd`, `662de8ed030b61af9b8694df54c491659ccd9fea80bb0a4fa0489d5003119e91`, `0b1c3d2e625ddec25fdd36383c776ec6dde69bd2518b52f95f47017939528cdc`, `fc39bddcfc15de7a07b0b50fae3001cc1e71a19037476c6fe23edb741dc75fe1`, `89d8a308f9b93a33c6b0ba59e66b8c1cb1c7b8f0f61a3ae075100f616cd90c21`, `35f437348ee9e32437919ef0ab93216d3f913a8276f1d46b670d9f17ed28e865`, `bed95707c23c05a10a713da297c708dbf6ef5414c50dcf4f869b0069dbd90075`, `3ee53468ba78fd101be81510abd62a32724f3e63200bcf384639859ec03f9c32`, `0f975c949970e410dbf6bb6935470caaa3cb242178eb8bcbc964e2529353078b`, `f12a8ed141b17a64f5f1cf72b5137b86c2c3dc3ec331ca8e5a8b6cae44959756`, `a31d95968cfc04ebbf588fcdc206008496145bf150031a0047f098732653b073`, `74c4c5500ad11cd4aa4d5db831edffbf7158d1e34e755119b3d32bc161b177cd`, `6447fb871ed21eb5196df93d859b65603a0f2f122025952fb98f274c62cb40af`, `d8c30b6c95d1b3747f560471e9c2b2d75f5ac86bb018ae0863799581831cca91`, `943d410bf1dcef185eb007fddfdf5d347aa866f3d709e5262fe9e9c38939032b`, `6aab5098d503ae5a6e18f89a6ba35f220b787b0ad76f3145b03c175dc0eb2b92`, `0b4f37af654d62148a72a7a28bd4386c5fcb6f53e0b92d183b0d973c3fe1a97d`, `b4df851cef4d21bd01f46b140a5321270038abb9ca9e1c9e25b0ddf32597c9b6`, `7c7f3cd9b0853291e82467c06691e1df41ed322a1fb49dcaf308d8d315ce62f3`, `67a208a6c63e5a26945fb400598b24ae4b1a7a5761eeb0c22d7b6526c340c648`, `36e05ba7bba7e16a8d0a3e7a4fa7f852d8df9895dbd0f0bd6e9db41c58e73046`, `2ec6a01542a27280f0b83e0bed83f9bc7750c527627698c8719fa5ef4ce46d85`, `d553ed909f991a4c8e908809537826de5b6ba4dbd8175412a2d65deb8774a24f`, `fb7f3a6e918df48dfc332eb4dc07fb45693b8bb9941a07c1422af161493a9f11`, `ba0cb4d9881781b4cb53a13df5652d9fc5420613e900bfacf215b0a32c983edc`, `038f8f721d795c2df117a82534b76499537a0114c1d825eb11b892c320b855b5`, `test-a2-88826425df7282f6`, `impl-a2-b371872bdb7af4ad`, `fa94648e2c63f68fa955ae42093fff89c7f76d9ee0dcdd204d5f2483f8e0263e`, `ce0e205746da5bb63b15300e19e9b044c357171d34a392104aae78f5628758a5`, `d28cb60fecf9e32c2549aef37dfb20ce92a6d9e8f09c2a911a0c1c2b27705915`, `24f73d6e30b029359c16a25359ecfb5683ffb0f846abade92a37eb81350f77df`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### luxon-duration-minus

- Verdict: identified
- Decision: needs_work
- Interval: good `88959de69002626ce506aefd3783d150d185f0b2` → bad `9575754ac190cf7bed5776b02f5616d549a6b112`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 154496 ms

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

- Attempt 2; test `test-a2-2d99fb8643794941` (SHA-256 `2d99fb86437949411baf3a19af0a52ae89948fe809f82dedd03e130e41acf0cc`); implementation `impl-a2-f10b25d19d9c696c` (SHA-256 `f10b25d19d9c696c5af2d7c0c2f9ede729cd321d63ae3ca5913e426959a7c3dc`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `d38910fb705832591e06b63d5dda009dcf458442be40f8ab1087443d4c2338ef`, `f011dc85b9e8fb1879abaa65c9ca2e3dfa7e6c44ee2683902ce4ed06db3f261f`, `1d9edab06f53021569b9eddd0669c575ecb512b8162e7af847a89e1e843d1a53`, `36031d7a575bcaa37d015c038d59ea1ee8b6004d099d4182a47d3567b1f47884`, `3811bff5ce8d52e5a220b405ca3995ece14e5b46f20b2ee4fb7bbb5064757fad`, `87e8df0963a55140aa4c670c0b29f1b5471294825d5e860f83d669fe6e7f2895`, `6352f316bfcc6f91047b9b45ba7954322832a2987b74774028abc2741c924b4a`, `1d3f4001c8f2aa4ca8395c98b42e287952852042ae6a4bd907146713a343704c`, `50d9a0e3a8cf4231bb423d430366e1555dab3dde400bb6e96bdc0893850a0a7b`, `9620a94e2788c73aac1136720d233cd79b3de701806a05e5fd74d50d0dbb71a6`, `2b1c40b0fb8f4a7307382d44e87d8d06a11b3d215fb72b5715f28d24832a0108`, `0662f50db250457871db807576e30b0aa59b6fe191690269c8ef75e17523567c`, `1f657231abf5c82905692d85f499f10cd195070ebefd4d9c92bf9f2f9e9f978c`, `21648cd35575c12e7773f2a5b112346443418706a47f991a1d566b6fa764b07d`, `ec88afbf1ac5bd83e9eedbec6a32dd7a08bebf5be7111f6717722fdc522536cb`, `d5cdc0e3c05a70e945e96f1869fb482e36f39562d050159b80c17d905c365b35`, `4cc0d830d8d6322522092af9d45c59b2d0cae5d3b607d70080b76a64f68823e8`, `debbe3f9fe9552d5b04105fd4f445d81607c19d8cd87735e7eb57d714643f559`, `459c9ab57d6786d9a49a4efe7610cf6c7e61bea55a01d9cacbee2cb491daafe3`, `3d345a913aba7ebb8e8c54e7949c49a85d17fe2664a284241009514b2573b7f1`, `8c6e8abd7d376c3d92251f16f2ac8b013c527a26d2cc241cab208d4a353c6cfd`, `0c31edfc9a07584e1f5af78f9b08410b7aef08b0ff2c9a31772715f76c14419c`, `57a1e64288e4d55fc200530ec6ac01188ec0355466fca854b7358289038e8d25`, `da523866a495965f79b14d700f840579de7babf67b7e769e31f12fa36afa8180`, `test-a2-2d99fb8643794941`, `impl-a2-f10b25d19d9c696c`, `4b34c7325fdea44b940aa93c4e2970bd9a450950106429247bd61f18cde1816b`, `14c666c05dc857d19b8345df51fe626acc10d9cfdda66f349058d81b1f9c81b3`, `eb77d827b167bf9649c8e3a346db6e9cf513edb1a651612eb48078bb8dfbddfb`, `00194ce06bc32826ba9a72dee4c083bd00875f0643fb5b82aac338a72ce4cfae`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### underscore-empty-count-reserve

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 7126 ms

#### Probe results

- `e4743ab712b8ab42ad4ccb48b155034d02394e4d` — **good**
- `e4743ab712b8ab42ad4ccb48b155034d02394e4d` — **good**
- `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7` — **bad**
- `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7` — **bad**
- `2c41dbcaef05691584e4c02a396211697483066c` — **good**
- `3d118cf09fe4d3432aef9b5b6ab43e57ee9af34e` — **bad**
- `fed2310284ba061c2497e37d447d1d25b2a5af47` — **good**
- `35e6173e4c8f97b984619504239185be652e0594` — **good**
- `cb95672d7e2ac52f4b85d75d61d578e633137c99` — **good**
- `1e68f06610fa4ecb7f2c45d1eb2ad0173d6a2cc1` — **bad**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `<redacted-culprit>` — **bad**
- `<redacted-parent>` — **good**
- `c97f687579d3e6278a0a9a44df4c0b75f522ef41` — **bad**
- `d63c5f48bb7cd7689ccde579cc323f26ec45af63` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `1ffd2664c5ec34ae4ff0c72b4dd406d450953bf10a4681b1688d8e9773ef4983`, `b8a6482b406ec77016ed6b11a3de0c07970ee66bf2951274916fcd640b6640d6`, `62e0342d593ca3e3a35b920c91e7eaa5aa95cde25d0177566a32063c613b754c`, `d06e6ec00928017300cee8c0f7a2d1f2a8fee357efddac7620bbb50c3ccdc462`, `627e2e7cafee048811b12fce664fab7d2e6d489695c07e2142769a28c942101b`, `8552fdb116433c5be4e0278c80e8702fce4958bec7ebb916d95e29946e0c1348`, `0ff6057f05f7b767062c2cb25d2c4b73eaff72aa2ab4c6841dbb5dcc3bc45147`, `38875b7cb3328fa1a4d7bcb3c04a0f70eee96a007ca02d4d559e0cdacad19304`, `7170de605e72fe3ed82225623e62592acd955194da344532ba0cab0a4cd5a0fb`, `c8de45e3b8823361a8b8c8febc90ac718e222943c3de9175f683a79bdbbbab8a`, `69e4b70b6e98e85834371e35a33e235e17ac2736f0e0e56e2d6267c8faf8cfcd`, `60d0dd64316b1778cc5a279a5583ec7addb07253eb8e46ee8704dc1b7e8f1db2`, `bd439b49ca4ed1e0ca74d606cbc54b6b76d728f20e68e48df219700ee687ad88`, `42b81e205962536b199d49a01259c42f26f9dcb2f309938b09a11d0443114099`, `9fe3a22f313ae7930dc03152ba9bbb75c0af8ce0f8c31073ffc2afed5e3b7063`, `5bb6f6b0ccac64a99e75b6552880a1f4cb486aec137be3b64c6dc41ba9d7b959`, `a3ee25b002c3c669db9092287a37c4b26c07c017f7929cd378d294b25ac1b3d3`, `8d623cada839f181cd28764c3f50f9cfff7b31c722a72278d2bff3d020b12539`, `fb808390c9a33804b4c567fef2157a67a01ab2ad9050250adc24b6c0ba6afea5`, `677b8b1907344ec55222713d309a4de8d7e3f37df8625b18d2589a4a36e2599d`, `db19492c06e14b9e8ff1cd8ef5a3f4c9b61998569d7e0334c8d30a2618319b8a`, `e79770b7ee6ea8aa2749e090d1529caf4258fe24cd7f0277cb998e37b2e8a9d6`, `10fb52f3cc78b0c5af3b17b5d8f5a52dadc32b90739da5ecf04935af691fd75f`, `04142d619be6950377c383785011844007dbf12dc58a887bf459f619d46db3c6`, `c8605020569264c6b7585b0fc80b84fab2d8d020d57c0c1af5ac1ceb06ee3d96`, `5c2b53d090b2fd2c6cb9eea6dab7d999889dd9be5d704aa68bd02a125f37c479`, `f41c1f4f236bdf483bf1c54a829a9f65c94f826398af91aab66d525cfe1fb608`, `ac7abda6e4d3eed51049540b2b9edeb6820406e5f140969d3d9c0201dac1a509`, `6ea2e8533b71eb12f42e9decba8c994f598e654c384d706ea5ddff71a5fd4cff`, `c5159f4b9a62b5acd8e2d9c88e1b4a2707e47ba6d2a273fbfbfa1c31c37e523e`, `cc24450b3ca05bd9fd49e832836a59f9633533693a38d3e7d88b3b806f5babd1`, `064006f5c7f8acf836b769bee59a8e1f34cc2a0eb28187f1cf0867327659e26b`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
