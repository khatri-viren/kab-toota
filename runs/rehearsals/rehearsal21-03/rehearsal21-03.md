# Morning report — rehearsal21-03

## Actions and totals

- Cases: 6; ready for review: 0
- Run: `rehearsal21-03`; execution SHA: `9d61fc13ca510a402e3ebc11d0df575930afa0e4`
- Started: `2026-12-20T17:16:54.099Z`; ended: `2026-12-20T17:23:27.564Z`; elapsed: 393465 ms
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
- Investigation time: 10975 ms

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

- Evidence references: `89064020e6da6768a1fa627aa4da698ae16539310eaf3896ef19c6c28a9175ab`, `16e017ece64be7d2b2525045fda8521ab9fc80dd9f9d797386c81a9fbd9ac88c`, `cc79d912c3f1ea7aed670d2a184b8d8d7f99f5fecb3d5e66f15d31952339c72e`, `48721f4ee3c0fda61cc12092c46a9f54645829530b11fa4f490c84eb2ce99f91`, `7810834d9e0a3d11a96e46dc0f95fc5e703cdf03df4e57550cc8efba8d4ec5bf`, `730fa0fd8e58f4b396bd9b8a8e15c6b99ebbb7469ba701ff518e39b0fb24f66a`, `059e2c4d5d09833f082cd9c2a49292465565cc6e887683f5bba9febbfafb7f89`, `04f00853f6610897af7e4cbea94c380fd7a25d9511828e97a4124c7a52fc4add`, `052f68104414410f148b482753d0aeaaa5502915a71069c21b627f908331f32f`, `5a9f5d90609ca9863c93ea6dbf16831b5413659cbc16e5bee0ed766c195f9468`, `92e017d75a96ef5cbcdec1c98951fa91bc7c5c823e41018e777f4c4d97beb204`, `3e94464ad13cfa407a5c2a65d4666c7f8d42297a4307ce9aeda2d7b1924b2fae`, `35aeea61a77daa282c2abefd78c8f05975dfdde0b762524ba631333dc848a08a`, `d55247d03ffdf6201111ff2c9c2a391d24290678f70f1dfef1361fc967722078`, `8ae90b33ab83400667fc932580b8842c45cf6f19023b8180de3cef1d778a9ce0`, `2e2666cddf457dfdf5a9f35c0cbd505f91962a7af0abee615b462ca890e32b1d`, `11d533362316299eeaee367595513b70fa35d7dfabb87ce635c4693e274f8d31`, `20562b37e02fd13802b3475d4d23bdcd710f8c954c6f65e778b503cca0cb1195`, `e6655676b5bf1ffb6ed0cfef2275ce259ed3523db2cd4708dcd1083ab41dc6f1`, `5f38e25943be71e8a5518669cabc0b55b150784c6467e75fdc24b1ab4d4a379e`, `8a2852150e670d98f5c9b3dc9a704bb54eb29f04508b263148d97e395ff579fb`, `a4d59fb6c1cd312bcd4e954335246a98abd1058d6f2119152ac6867cf921ee77`, `200f867c2c732154adc4596e801f11020679dd576c531e308beac34f7e5912b5`, `62d40128f865524ae5a33bd124e6266eaf5cba7e8d88ead0f119187c0a91a8f6`, `066ba563e185cd8f7eca7c0eae16d5196ceb3f3672b681c58b0683c0e3123e77`, `da5a74e78f35ea7fa0800e1ff87be849fc8df5840fd707824275ec84315a3dbb`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: needs_work
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 5333 ms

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

- Attempt 2; test `test-a2-d8077555142e4a39` (SHA-256 `d8077555142e4a392ae1485bca38deec03534456f2694e148ff71231f56adc61`); implementation `impl-a2-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: not_run; Test after: not_run; Independent repro: not_run; Suite: not_run.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `b4b38a2941bd682ba86dad897b761faa2b20a9601cdf301b1e3bfe461755a557`, `1776000c6e167cbbd35246865d2bd0cd7b2dd463f2abd3a91ef4c01d59aa38fa`, `65aaa4a6afa0a5061211a6c9d420870cf54409742e5e9cb26b6636abc2524912`, `5bd0487d38673b58402bef9ae9b86bce763efdbcd661f0055ca73ad8904e3f1f`, `d35f738d857043b01edfbfc64cdd39f21d59fdcd0754445c4a3358b647fdec78`, `9b65011c1fceb76bf1b4a4540e5ef21b497ab51308a7306364720ed52fc20779`, `5a2599135f437db69f3310de7d6c4acd8d5d9adcc3379dd678b4c84044207c57`, `08f8b02cd0f481987f041fa096e1ed909511b30d67881efc0d94809762655933`, `4dad1f75647ae863dc82c47e6b295dc36b630a0bf3da2a5fbaa7aaacdb2197b1`, `2f8c608bc04b465db2319bd3424127e8198e71eefa07584fb08503b928499721`, `242b5188460f7ea3943a728305486a14949f9535a2a0a0bca7dbbb858de7ad24`, `9134dffe9aba0e1d3d8734a94964ba547889da55912f96475326411acdcffa10`, `e9b8daaafd72fa74b833bb6b7109c5d27e8dde03e86f24cb3ecfebfbffe9ef6d`, `6e4cae1329cea7d5d113dae3ac1421d2e2702481add241b1d40d61263cae2090`, `96c9f856b663844bdf85d09c07e92a88576ab6d7b92852d34ddae63773aae1c9`, `88b4047626bdda41312ca54e27b44b957678c32c27f74b2cede41f1f41344e1d`, `93c1addeab69b1f41d816e3fa00b09e289c77ccd66fed14b59ff76b765e47fbd`, `8c0515b9bc64388ac93731f1cca0d1e6050b66e3d8fd7ed145f68b1513da5af2`, `86ab31490c88db3646b1bafe880638a07d9f022d4e0b5c49965e4d5345e92e9a`, `1233531f69a6ebd9dae5bfb55070b71de2fa8cbb1aa645be8803cdd42f40c070`, `4f6943bc3bdfa1449816514d793cbcb024b436db485582a7bbd21e9a0947dc60`, `ee508673370171269d648c856e8ae55d9c100fc1ebe53b9bd50e1be9a0558c38`, `5ddfc573c286b0cc43555cf0e517162509ef8374dfe1dd2db3a817655f367f38`, `test-a2-d8077555142e4a39`, `impl-a2-4a724237dd1fa763`, `2496c3bbbf1f39d86b4625334aca08fde7482e9d5a05b8323004c383694043ac`, `4f74d7e1bd473377538ce5c759d79a62b6e2765b1b54ec26a795625987a4b6ae`, `6903307e99044d2929b2fd449618bb0bbaf0df620cb17efa0f270a3631a446d0`, `7c0156a5d6593302bfecaa4f9b4927c94b0f939ece30e3141f5b74aa8d554a92`
- Risks: The regression test did not establish the expected failure.; No matching target analysis.; usage_unresolved
- Next action: Correct the failed checks and repeat independent verification.

### underscore-shuffle-string

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 7174 ms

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

- Evidence references: `50e01dac470ab987bf3d376ca636d00f678f96cc65d2a7b5619fe5aeee0807a9`, `61514dca558df931e85c62ab012fb5b1140ad837a8b18ad21e2e630763744d36`, `126b7c62dd62c11e5c251f83c90b809cfbd6a77b3ffe40cb6fbdd8ffdac452b7`, `7a18c7202c587c88c59300f20b1c4ea9d76f192f0eedf51a31471b6767c3aeb1`, `683c83e60dd05581025d2e6af063b159e83b016922a5d705bd7fed9dcbfeddf0`, `6fd9347115ed2f179cbef5d948249455f89e92b5467e6fa81ed3acb377607bdb`, `93bf4c43fa19093f14d59be931332eb702c43170bbb91d16ad8f97dbf81098e3`, `96f54ad4bf9cb6145b50c16b87170148f01986565afc497ac5dd688b93a92cc6`, `b91775dd5ac2003c2db29b15b7622f8135288480d1b59ab8fabc46eb15308d91`, `75fd3e03e66bfbad5170edd64ffd4f988f986f53529cf8f4145781bafe8741b0`, `a99fe47bcd9168aa78a4b83486abbd001c800fc7ffccac060fde50b5f6277ab0`, `9180b6500dcc944138178641d886890a21ee4efdb24404ca8a58713e571678c3`, `ac2562b3a148203a8b0407c78bca3512cc854916aca12f8965008df82f8bb30f`, `f7d349adfa4e811b93d4608d56aeb8f2fb14c282e783d25fa66c59d179dfd207`, `671814bfa05078f9d4bae4b49ae56e1af8fc5626de611c6d006fd11f3ae4ce53`, `92395ea67303b617bffba0e37c550a190b3d033a07b2a43f790fdd35b2dda9c9`, `fae25a131e70e23cbe93e58aadbd055a1c0525fd489bc8591699e3baf1975994`, `d890dfa86ecb84628f23c8d5715885bc3f0121dd4902c754ea81acc4fc153e20`, `ed8335e023562f99d8f109eb3a117ab93bbad0a66aec8c85dcc3105ca9e24004`, `a5504313729a93de2f142a93eb22e59391617aae49b531f166316c85a67cfda3`, `5f67a4b83bd6530ce1daa7d4b94157333505307941c60054ace5ac1edbf7eb09`, `30adb8910e9ebcc7df8222e65b3011662e320e26ee20de27cd65931198261120`, `a91e3aa3fb558e1ddc064d0c682e6693995d029b8baec31dd2a5913673458478`, `a671bc7687262edc0ab8238c2ea464568ff14c82fa67bcb4274246482f566cf5`, `62b2b496e0ef48280e5337f6b15dad238fba5293cf93da56747895271dd7faeb`, `2bc3f2573c9f0cd8ffc7e470917c00bece9d6a0c6ace26d93a8709aa5949ac37`, `a444b1e3f259262ca785cd25171214e1348bf5220f3ebcfc849156f72f2837e4`, `c0500daa506fd42f51a6cc01d9233d1592b1fc069b2b8f6c46b44951dd38cbe6`, `f573534b6ca289200832e0a3dfcc98619a56999b3a06ac93f55ff33b1599d7be`, `8798c1c0aa6b064898cd65c495a5c0af7eb9acb0c162083f60ac929636f812a4`, `f161d3285451672325a76f48c31e4c36ee85dd09c1c60371e278c65784bae8d1`, `68082da624ad776f85d3edbc01383f39e5f86159d9eefac06707e6a26c5a6074`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### threejs-extrude-missing-caps

- Verdict: flaky
- Decision: not_attempted
- Interval: good `c6620cee323838ead14035b37008f401edbc2ea1` → bad `f230fe9147bfbf9c689a8d62b72d757395a513c9`
- Culprit: Unknown
- Parent: Unknown
- Candidates: None recorded
- Investigation time: 139922 ms

#### Probe results

- `c6620cee323838ead14035b37008f401edbc2ea1` — **good**
- `c6620cee323838ead14035b37008f401edbc2ea1` — **good**
- `f230fe9147bfbf9c689a8d62b72d757395a513c9` — **bad**
- `f230fe9147bfbf9c689a8d62b72d757395a513c9` — **skip** (timeout)

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `4aaff893887de37186b5102027b7c8ec5da379f691b4a5be75ace87fbb404e07`, `466b6f21723fb3782fb61a4f8369bdfe8c37846fca01edd81e39bcf742c08616`, `0d8917c1fc7903ded134138821acdb3b587a329b35a78fd226d05c912ca407d4`, `7c0754f1f82787c7e92ee9167fdd98473a808ebf3c39bf501157ee3c67e86a9c`, `2d876960fa7ebf47f902ca29bae99275ca2e62c6414dc218bbd6dbd4c8b320c8`, `5d21f9151b3fbaf72c8e64243b8b2b0829568a1c99bd937abc4965c6ecf9477f`, `4e28b6e3b9bc6aae09467fa9a588ae9a2d40d1aaf63fcc22afdb0e509bd18fac`
- Risks: No confirmed regression boundary.
- Next action: Resolve investigation or generation blockers before retrying.

### luxon-duration-minus

- Verdict: identified
- Decision: not_attempted
- Interval: good `88959de69002626ce506aefd3783d150d185f0b2` → bad `9575754ac190cf7bed5776b02f5616d549a6b112`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 143827 ms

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

- Evidence references: `21f58d3080901ed5aea6782830b2d5aa69e9dafaad492f565c78706ec6847204`, `03e5f6570d12d7ca968231788b54e429ee9b9f7da26e2a6c0b7ebdacbd5ccff8`, `4b2d0b523c4eb3f4e62e5f5dae10a5b469f0166ef9e1f68bc20fd75848d9682f`, `0d7c0c9c1b4163852e302ecd78a7488c9b6259c1c2a109c38a3777796ddf9c83`, `3aa2c76da16ac61a440ae92d3f385c0d23aed765c4501b7dc13cca372f16d522`, `05d6d94856b639591e0191b01d79e5359ad7b0f8e1fba86530755c1fc541b443`, `d9f7a1407450d31ce7fc2850f3d46a45f29da67e8611ae58e4a8d7e08dc48a01`, `0af7084ac2d9c78a7eed37dcf350fbc19d02c048f704cf3ab301461681cf1da7`, `034254fe07d7e1ba19a4a9fe379e0c70c16ca4b7f108046799052769634d7108`, `b59ae6f1274cbe194bb5ec7a6a3adf9c39d3dafeaab9b58cc726ecf8dedfb8c3`, `335bc56a4af0431e116351793aacb595715c54eb3951b24c3be8db7d784ed7e7`, `429a755ac9888a29221a8fbe339584066d81b0b592c9e98457f4dc336d9d4e04`, `77fc7c2ff982c7e869ba95b6e0b199a7fda6042b431562b430e05460efcc62c1`, `1f6269b7ce3a89ad74eb0d10a7103badedcbad6ddaa68e844fdc92d6cfe9cd94`, `6806c6b18a3e77293c58883a9369f2fae554d009abafaa85d99fb52c8603e5be`, `3710d7e12d455a9eb4c7034c30df0a00d90b59f0e2156ae4c01c36723610c3c3`, `a3b990699841ea28df4f4cb334d0eed0cf669e0fbf6478b59ec787f7594d64b5`, `b4839770231db7019e8988916b4dba3c371a73da99a9c4c30233a8231310aaf9`, `343ca49da81674000f5850cebbd0da1ad705e7075873cb4c9d0b2b061d70b6de`, `28158e68d7ed9fd19164df27b6b66ecad7a7f45cccf3b67c285b46006cc6a5e8`, `e482800897871842ac3e5c75cd5e9f66bd179faa50999ba1181299494295ae83`, `252a3e05f07e305f5b288e3151ca2067092ca4fcf68304f3eec3396290137ec3`, `86be4c338106263a8cee77714c86988980cb7fb07ab991a31cd1e60997506d55`, `b1e3b88f1f7e9fb1df1fc87ffee29c1dad443c6ec70216c86b17a840a49e9c7e`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### underscore-empty-count-reserve

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 6532 ms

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

- Evidence references: `a148d94b25426ce52e72eb39d8d491553d371deedfc32b4ddc8a746d93589206`, `5a3223aa970bf1ed031aa5a6bdb2f0891b194c56303cbf9faee9987614408fd7`, `928cbb622f72c5fb1d8d2ff93dddbd4a9d38775873f960ca61673d60385cf5ce`, `1cee97d699f315d7392a9c1c7b622bfd1096e8545f0db4afd39ffe2d622a8dbf`, `47d914bdf1d916223bef5c77f2145c87e0bf5a51ab96a65d14354734afaea8cc`, `a8e061b87beb77ed76c215e9beee2ccf05943dd4269aa6b2d13922d39a8ab479`, `acf899d721a9e601e263b4768d2c138841dfb19f9a9cfe7286582ff7641baa30`, `977afff4f415f3661be975a25e1322f897282b0dd3c33825c6061a3c4e3e0523`, `0a6ca47f24b4af52fd7900cbf923868c7ef42de27543c6db1443bda199d65462`, `78880b5b42a15463e4f35ec2e2921a878b6318e9f29e0f96e18cc26620b9dac1`, `e0fcb39f54edcd7c2c90521e3284074b2d7d93e296b9920bf1e3a104c76589ca`, `8cc509873f3e057c09b78e7c974902032a786ae939ab4b459371f68695a3c0a2`, `dafe28bf85ef7622e21ffe8622b5e58bfe347f92dc51c9b5448743bbfb3ef28f`, `e712cedcbdef64a963814e11667d184964d0d9ee67f6001a2529551cc41beb07`, `dac07ca062b7a8b82daccbc10cd0803ca470053181aeb605f2a86aedbce9b505`, `b0c6faa03a942895a49350fea64bd31eda0b58da1d14850d2a02b1ccc3094938`, `23a47e15576de2c1ee380ef85d5ba29cb2be4ba06e08e84feb4e47b4a674cc81`, `51f83aae6cd0bf07f78a136c9fafad8c84c77cc4c7512610085109d896e065d1`, `c9c71932e342134cee85bd7aef979cb5fe4d550e8f43d12b3448b3ca5f1521f7`, `d8ae51d82be8e03357ebd36cc63917e10e3d9bc06be6ac18d6f22263b5219b68`, `d7c123e8922d8719d2c0d861aedc1a58f444f199a86b3fdc6f98cdc52b60618d`, `70509a61e52760f2acedc04cf0702c8894ae671d4da30302968ccffc9a5ad40e`, `8ad597267637ecc91250ace191d16a42b771e8b9fb4803e0d3739f447fa86902`, `98202a512c009c333e217dce1dee69fe7c2da65db7f422251d768c43d42875fb`, `86a12eb45ce8043f2a1ee31207cdf0dff8c9026cdf72bc40607ad9f52e403195`, `8297be8f91f58431ad3110ba46d303e51b2a7d4afee77c49a0ef422df763c737`, `89160774579dd4e8b038478938c0cac9502b06b96e242dc4cb4e29c35266c66a`, `20ff299557f4eb9ce1fa60b18c7d738adc10dd7d6f4921736ac163f072118eec`, `2aa986c36ec79e4f6f1231cf97fe0285dcca85a300a84399f48866e747593754`, `496130574c8a1b5d51b8a9e48d4d493be03a07588aedf6447bccf2637f041f07`, `25c23242a79e4476e330056fc0b965c4b0057cb6f54d05190d259e4e9fb4b20c`, `4b1f190bb06a4a0debfdd8094096ca296db2c72983c9fc3a91b1bc9cbfb88567`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
