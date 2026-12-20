# Morning report — rehearsal21-05

## Actions and totals

- Cases: 6; ready for review: 0
- Run: `rehearsal21-05`; execution SHA: `7e1865aa0cd85b8bfbd3c98452abaab808d47ac6`
- Started: `2026-12-20T18:17:06.793Z`; ended: `2026-12-20T18:31:42.969Z`; elapsed: 876176 ms
- Cost: Unknown (not reported)
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### js-yaml-load-leading-blank-lines

- Verdict: identified
- Decision: unverified
- Interval: good `8a73181030e075b208c8f4065a4888a786365ae2` → bad `c50f9936bd1e99d64a54d30400e377f4fda401c5`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 8209 ms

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

- Attempt 1; test `test-a1-ba87cf7e79080f12` (SHA-256 `ba87cf7e79080f12801089c1f5f4eccb0e1c9968b7425606f0e6a0fbe240e0c9`); implementation `impl-a1-82cc6a33a9fb1fbe` (SHA-256 `82cc6a33a9fb1fbef529d34040ebeb82cab847398d7e08c0ef5dddec80101cad`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `5a065e4217932a17c521d43f16439abf59a288d8c228ff0456d47c25de359b8e`, `faebb104f0d95d5fbc22dde0ee62ccd89c1a0344c94aacfac43a8483d388df57`, `2fc317ff8bdca988916b66cf99fbb833eedebc935fcda2e8b4ea5aa1d4a13f64`, `16e017ece64be7d2b2525045fda8521ab9fc80dd9f9d797386c81a9fbd9ac88c`, `0efda93bea7e456a1ffcde96fe6a1a0c037aed7d523c6efb553b6a158203e757`, `056c3a1c0dc5597df8fb7f1cd62ead1bdee1f81837c48ba830b5c482907db791`, `6ac5fe4323e3ed5ad6008bb7c6b77af67ae3164ebf820329c5243f2838a74311`, `87d235be891999af926d19cf73a5509e76dbe88d5874cefe86508223a505767b`, `303894e76a7960b2202a651113c526150168e2788901257cc3813ed46bf3150e`, `d6ace88c47eb8c77e260dfa06b5bd9ab89f2beeeca77a1847e6b6d474c78483a`, `5d3f0ca41c91ba5ea763a61c2bf6e4d699c3b5fcf7cd28eab5c6ec087dba363a`, `b86d793d7033b649d17d8401d656d2320ecf46b0b0a853d78e658c1e876850fc`, `3617424620fa6e5efec6b10465fa626ffb774bda8358cc493c311a9e3eae77c7`, `5b4dabc76ede4f3793d0d2ba0a5d8d73e276545609ac22788157d1961723b929`, `6d448d5790cce3573d54ef439574d0d3de8ebf1f80ae10a1d097f083ce661191`, `4437490e7bff569c34e859ebd308320786d2297325cba7d92897aeaa5e3a93cc`, `379006a1152d0cc607875d652a4c07e14eae2cb37a217b91c812856938f9e158`, `6231c907414ee2526955aa4168e165ed3ed1cf79c75a8a481750696828015ff8`, `760431528d35223a55b53f56abbe3ca04dde37d8bf25f64856c2c7328b8a2c46`, `7517e66c5561fe6566f9f2032486a6c55c43dc7de059923056985a2ba38330fe`, `e455f8b6bc90adbbb05527ca85c5b4fa488f7f158be7e72ad73080c4b10c6e92`, `f261a5bd18afdd94f0f54b73fbdb380804bb9cf9062a239aa41995866450a6a6`, `3c76bdf742d8cf1360f178438b1d057e94740a96102b1d92c0fc041883f5625c`, `c2b0c5527591fd1145259acc8737ec152d2bae3bf84482701a45ac5c41a66e34`, `c52b107066aff54a3a6774ed5c50ba27cdae2966e0cfc4995e293d64e3fb9515`, `37ea956c9159edc27cce3cb96c96321fe30103780a366547fb38380d69e0249f`, `test-a1-ba87cf7e79080f12`, `impl-a1-82cc6a33a9fb1fbe`, `cfea9ee5e181dbdc38a254b1a5685f82dd79554afffd01b32375aa4d10d75bf9`, `d5a9285fead3cf904b1c5151742b1df5e13b2bb5339cabbb1645d54b0b860e78`, `69fe6d90f84f021a76434b8a1d967d87594e52171070a6a69b60511fa684f057`, `021409e21c111c0531b27bf4cd695f8c71f34a8d93ea82feced2b6c724993774`, `5a7d38df41bf3a7a9be2fee27ed42cd6fbb481eb830df6be9b8a884bb7edfb28`, `ea3e6829c722be39017cf9ba44a26b0d4b6d0268153b42953d4f14ca7ee40bc5`, `b9f86f6bdab09d5a54efa7dd64095bbc0a48860b70fe1df937360583d25dc415`, `0bc50e8af111c6235e1f017df0a7b89e70e634d0be5886ff2d6ea6e0e3f8ab8c`, `2f8c0a3e953b465e6320e258e1b1941c99333cf06f2cf63cb2d0f804955186b9`, `2b4b0fac9b0340b1aadaf00ea0907637e9df4b859e52de0827afb1a2f019f82d`
- Risks: No matching target analysis.; usage_unresolved
- Next action: Obtain missing test or target analysis evidence before review.

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: unverified
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 5366 ms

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

- Attempt 1; test `test-a1-e106c72aae21cec8` (SHA-256 `e106c72aae21cec8b8fce159cbb769caea03f3d9e85b51941459d04576d81722`); implementation `impl-a1-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `554ede7f822650b54bc65b5b4b6cd2fc966fca1d8c0bb2b027b809f9bee54cd8`, `8278b36db9786bd6e34899b81386b51061632a384b18746750ec652cf7f86dcc`, `eae1cff06768b2d507623559d194afa5160b3233d106c7feed931dadf35efdb0`, `3a3495cc1b3fb69de39ad012d1d660a7040331d90f313b6bd01f7af770e6bc63`, `6e5b9dfc97d985686afb1e687b2fbe579e74d3110fe2ce7c0c4a416d49049fd4`, `ad0fe069694a16018ed7af6f0c6303463a144641c6d6ef2d04594fcf7ee75f80`, `3a560744e0ac5b7b61bde0cb232557b07df4397e4ad473fbcdc7ddc94a1aa544`, `3a0ac9a7668370d28b4fc5fedc70a572d2f2c06972eb2be840941e11a34eb16d`, `5185ab03aee59abda9aae3a1a84a95f39e48082c9fac15599e11155d346e179a`, `06a573d708b41fae21ebee089ae61626f52e46567c5af2af600bd113f8290201`, `5c849b4ab999bc60bec97cbdb32a67cba0e4743a5d5f1f02a0b58bb66f815309`, `cf1c1e5728045d02fc3bf01457d96ad6a1f28ce3d9002f22d1d6768a4c8a19a9`, `ca28341267733ed75f43558a6026cbc15548935f0533c118617f73f04c9dbee1`, `6bb5b8e287b6e735deaf5c1845a6ed94193376bc9389e4a861163bd3c0e94945`, `1b3b63817c90a30032a60ff2e976c7f62ac64d319ccefd1c01b0da9370e255b2`, `9e70dbbd1e1b7e5f438b3550a860567654a88982840d86eed12c407b614fe217`, `87d40d8744dd99b5e80e9c4bd738bbc1751445e5a52049ada7481d76af155a71`, `7d55e8990db9562596b99c4f07e547d33198764aa5f769b69448ede65c1b83c0`, `b3559ab5f346d9333285a2aecaf5b7ae3b5871583652bde20a58f3e4fa747ffb`, `e201b3ee8fd6516b4b4defb0e99d5a89297aa403b08503a0ec1b81061d53d75c`, `b30ab60a2c66df3f635b8aff2f7186dc29754768039d52e7db8fd25a07e9633d`, `8483a8020d52577efd7d2fa87411406bbf83991125ed8a1154d7825459f353c6`, `f55422db3f1b7d8f63b06c395112df08478ede2ca2a159021342552c60e9e465`, `c7d550423e8358ad00d16fe434f1f6c77fb900048f203799407edc5c706ef01b`, `test-a1-e106c72aae21cec8`, `impl-a1-4a724237dd1fa763`, `55f06df4df22a24485dfdc738a44dbee6c339b476b8466d17a0eb5e3cb1b8528`, `14c555fbeaa6bdd783c92fa64778d86bf53ea40cead740f3cf94863ca5335773`, `d0cb2b945b60397bb7a350c3f4540895bc6dc4b5900619994c74f019e6cfb903`, `7b5891584b9498bedc5d01dd3796b775ccad4c14f8f186677a42b44b86cfb5df`, `1d7e41dc66b3d5b15113cbac7f98187f96dfda5dce6759ba0044180aabf20fa1`, `a560d09981fa2f127d61b615c493c2b39145a1255027392dff2a85cfb918d505`, `997b9f7f1de3df3dab109270f5dcafdb3cc1391395880c258df582513cd17ead`, `47f93e0b2590cc5a890cea2a66c33a7ee57238211fcf74187f64a0ce4ea9d727`, `d176ae45742d1fb5e6d929e2fc66ec9105dce9f7e922f0e5c7c8024df923b76d`, `872c7dc63be6d39e2a6f858f8bee775afedff9fc799aef9d2aef17ca05c9d7e6`
- Risks: No matching target analysis.; usage_unresolved
- Next action: Obtain missing test or target analysis evidence before review.

### underscore-shuffle-string

- Verdict: identified
- Decision: unverified
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 6269 ms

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

- Attempt 1; test `test-a1-6ba38a49aa441b7d` (SHA-256 `6ba38a49aa441b7dfdcfb741bc2db8d3efcca1e983dbfa75bf8496d001f960be`); implementation `impl-a1-409f628c0a961d42` (SHA-256 `409f628c0a961d421bf1a05a0ff9629ec36296789d5da678cfbaa6fe30d1bb06`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `0104a8d80990fdc11be97bc6416f2787953c377ce88662c2c4f63bdc2dcdab95`, `0b1271603e21548e85eb541d5d342c01c0fad84e07f29efb2d7f9ba165ab04d3`, `f3f3c5e3bcb45c5f7d21b1055f39500e2dd04383089b6e630eea0992d961f5f2`, `ee96a6524921d75e01ca267889d633e16bebad0636e03ad9b82a915f2ae0f8e4`, `120ba2a25f6900d3d8d5d80956c2e7dbbb73c54b8c340b1b691c9f5f77a36e5c`, `0a1d70a5cd141eb69c081650e60bff11b10aa92cb10e3a093bba27621a106e73`, `74a92e41f3d03b5bf4cbe90f33113c4b00c1574e9a2064834569480d256053df`, `788abf194bd77f97f1b7bca3486d92a96f7c3e2dc03b8b1e55879438b1c09c5c`, `51270d2da4f22f452ddf2a674e8071437b1e62f79c9c14bc031219abb60eadc1`, `0d61afe5b61ee6ef54b570a4f75fc867f5a549518e8aba3b15aeb726da9f6fae`, `768789aa382478e33ebbb99c56e02ebb664218c26b1ac3a86767eb9bf8d642f9`, `399294a2eb7744f48ff7f98a04aefc942239914a371244ce570bdc8280222ba4`, `eb5d44daecf85cd5a3cc2930f668aab394e0ea351f535285876bbc03c1458c7a`, `a08776bbf995a6cf6d7110cddafe6df711e2b6345acd0027156c9e0dc2389737`, `75a31d864637eaaa84fa7d4f4d229f0779f86d8f6a63ebfdebf54e8a98fcb57a`, `5a6c0ac2f04f0cdd5c0a804bdda19e667241cefec9e070267914f842204cd3c5`, `c3ad0a0565ef698830d9dd74125c991e7ed8811e8f9a046a066bf81e086bd6ca`, `4ae0f6b9f331aeb398e3ca1ea90c7a62614a31f1b3c1bba66966dc33b7f39363`, `ea71f8c1fab152fc8a4f90b1141b5e8b9a943b8968934844002b0e7b6afefb96`, `c5b4309add45fc55faed01c409d7caff772366447db1447235752eca3f6b3d39`, `adb020b6d34ee35d03bb67a8472802faa47013888b57b249620fe855458f014a`, `14b4c9b8eea5b4218af6f59030d6439c4cd9bcc818524102b8ad591998b094c7`, `99e9e056e08a62b4cc63006d292427df2160df7f7347666484a77f4534d6f686`, `73f4fbbebf6f6f8c489396d1870f406554d0ce234d546be0d38c4acf718a9b56`, `10adb9c8809a7126fcb4580e19fa5b529f82d537b64acb941168a1257fcc3f5c`, `f69a72cb9736db2a0817599bed0b7db6a4a2eb1f89439e8944668efd2e5504fe`, `6cde06ccfc62fcb6afade8c6ca1932eb6bf6addb7f96bad2882e9305ce9e54e7`, `8536a14983c9a7663b42b9dcd9ab60d0da56f6cef5fd4ea42bbf4c2b25bb62a4`, `d54af062799a4a4a44833ef960e67b1ecdc051435d186fa898af73737f0ca38e`, `c2a8d3b30b4741e99dbe9be989f9d69ad9575ee0ca1f0456b57bf532028d02ff`, `c41bcf3ddf395633d099130d81341d575c8ce6f6d9863aeb152ce257459b525d`, `test-a1-6ba38a49aa441b7d`, `impl-a1-409f628c0a961d42`, `b7f7d536e4238c0767405578b115a250c8bfd0a51695b3b497c2dd46b5a943f6`, `fa135928e2ec05e866e9de9c63358c60beb889bd06f4a5c609f743c925d6d8a9`, `53c63798dccafe87f61aa5d41cd725f43becc42be45203014854bc9b09f6c6ba`, `5ec1ab600d60d83ad280bd5c3b74ae210fab3e08ab1210002dc6b0955f92e913`, `c4346235a5c5d5d8e7913a63020b5dd67ac764f8a70634bead124e75f0973d37`, `be188b07d6caf4ff6bd955a588bc0b5a803f4056bc1be242d1ac24cfd300e1c7`, `d2460f1e3178236fa263d5c2efd6232af846d24f5986907e8956f5ca14a06116`, `c677cf33829aaceadd848a86905c233ee9acaff4729a792e1f909c1fdb4bdbc1`, `d216b222566118b17fcc1aca5924615e3591176ef42c1123b711ae0b9884aec4`, `a123e1d183da4d6a576addc70976363f00030a4d3f7bbfe02bdba1b50be607fb`
- Risks: No matching target analysis.; usage_unresolved
- Next action: Obtain missing test or target analysis evidence before review.

### threejs-extrude-missing-caps

- Verdict: identified
- Decision: unverified
- Interval: good `c6620cee323838ead14035b37008f401edbc2ea1` → bad `f230fe9147bfbf9c689a8d62b72d757395a513c9`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 444014 ms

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

- Attempt 1; test `test-a1-0f9ca29f3d781cfe` (SHA-256 `0f9ca29f3d781cfe9a81bf6b9caafefdec8cafbb5cc721f14d69be05ac0f39bd`); implementation `impl-a1-e527d0f273489764` (SHA-256 `e527d0f27348976485c3d7a5590fd3cb63604224c31667bb5c863df0e17ec17c`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `e1344b7343d71f348d51db10e3e1cb854ef1255eb2c4e7e17457e9130da22092`, `09c1c144cc113b5cf482bc19fb11908c365b2cf4cc9f475ebfb233a97ccc2bfd`, `e58fc63a5ecf3192f17447be0f8387c0354e253860d3423cbebf88b39d020114`, `4d2d0ac94e95b7b4b31505489bdc9ee4cbf3cd28b8b98291ee1366b416885257`, `4653b5cc717707db30a815f2a155a35dd3ab6e898f2a7755cdf90b062c3c2548`, `cb6db0bebef40e6767387f397f367cb43830afed08640b71752a4dc8f30fdfc4`, `1b8454b7d9e18916e0c590aba108ec5809dd2ac648525dc91294d72b29e88478`, `5a753f7c598fb591d94432eb4aad0a10cfc31343002e691037393e46e407632f`, `33a5d8e5a207771ac30bcbb850fc8e489ab840600e8345f897e52743c3a5d841`, `fc52ec2886f4e77106c4aead81f133a80040464388024d3639c6a9a4664bff2e`, `e4e9d204e62ebaa910abd0cc3aa531042a83f5bbeb9a8f91827b39670b8920c2`, `ef2f0a9f841c43c603bb3da3505750410d7da5518229793902a4673336d7f82b`, `2deaee643ef491bb9155b017c1bfefedc58bdc4ae1f36d1e9b0a3620362ff191`, `96aa3472fdefabc5046b8af5a40be296538e05871ffe2c268c7d168b9c0e2a05`, `6dd0a3a89a379b2f0dc8cc595cd2e8df7c95732d2df2826ab03c1540b03f097e`, `3e64e8fede34c710db3b65e64834b79a1c7b8315cb54d69a8d622e7422ec6945`, `099a1cfb447e2e1289fda4ccf85e404d19a300e8be3de5c02886f7e0df7e2b4b`, `426af8cebe7363c20d2d70d16cb17adc11d7853feea37e9ccf17210e7fba41d6`, `8443565a1fc313491a614d9f090eff10269fd37ee1964191321c364e6f90cc0b`, `a674b034cb580efab0ddba41845be402cf52969a08fa402842a488b0d6c03483`, `768956022b3a8f29c639b116281a5894281f06571caf62e81f96cfa11d659925`, `46216643a0b5204dd62cb1869cec7623b0e4acc0117557173475a50700e569b0`, `d9d9ce1cd8faf7b4adb2a1b847f8be7b3ff61db977791a927f781d9573187f5c`, `1acacc58b782afab804a927b6a3d67818840ddb3184ec0400238acf1915c7002`, `2f7b4c014a93f6ed7ae1f3a58a03ccf0feef192c8f166ef0a51de3f79157116a`, `ea4cb80015e590538258cc305a6711fc65950b6811957297e991b045d20ca6e9`, `93c0ba593a5a4ff7a8e9ce302bdf8991d8646294c58fbd67a00b6ae152670bfe`, `a3ac5600c6f887c081bea0b02f4326de9255b83a196425fd00dd6749b8ea78cb`, `62b3eb19d5c12686b58469fc6d149d0ace98621ab2ac9827c7b72d217521d0fd`, `0a40c43bc6ddf3ab066703ace9f899e654df4db6a7683dc004a52e9411ecc27b`, `test-a1-0f9ca29f3d781cfe`, `impl-a1-e527d0f273489764`, `6af5e254d7ee15ac44381c86212654e9961d52a0e20b4889f00c33c35fb62af1`, `f9f74ac0dac161dd5614564e0889db624f959b67b0e0c72db8d73ff9620239dc`, `0bdc5d2acf70d15a04cb7f4d7f016b95a269251bebfde14f45128afb91b0f8a5`, `1347c5f69823f9d3f4e8274249f1c4967a837a4b35158c097b30e2d6c19646f7`, `a43fc1f017a1bcc75fd5d433c5c2711a22ae1add789195a5e44a7a7f4f0cf7d1`, `42de23a7b8ce41794411ef548caeba47b4d38e8c1d641fa658d6c3c29ae5d7cd`, `a56a5834d615c98d40093d3acf79755a38105628bd775c7d20abd5549ea908b3`, `40db1190f6d228dd2d2ddd76a00efcbbfbbf29efd9545875c8075558ffb52bdb`, `bbc8c1fcf4e18cec78e2d365575844d608e41a0575125057fc2f28c160364ec9`, `e7632686937b529e2c197452a7627dd5380f4d917e50c783fc517c982b24486c`
- Risks: No matching target analysis.; usage_unresolved
- Next action: Obtain missing test or target analysis evidence before review.

### luxon-duration-minus

- Verdict: flaky
- Decision: not_attempted
- Interval: good `88959de69002626ce506aefd3783d150d185f0b2` → bad `9575754ac190cf7bed5776b02f5616d549a6b112`
- Culprit: Unknown
- Parent: Unknown
- Candidates: None recorded
- Investigation time: 72098 ms

#### Probe results

- `88959de69002626ce506aefd3783d150d185f0b2` — **skip** (timeout)
- `88959de69002626ce506aefd3783d150d185f0b2` — **good**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `80bcbc704a8b6ccd7a6c71b5d36562f8a909a66f9c877f302adbdde36b200381`, `adc51a8130358dcabc3ffc7bed90eb2da3fb922e59fe384ba5eac8557ec484c5`, `0ad11a13ab65956e78c0421af43ec25a383d22d6388b139b788932c8fb0895ec`
- Risks: No confirmed regression boundary.
- Next action: Resolve investigation or generation blockers before retrying.

### underscore-empty-count-reserve

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 6406 ms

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

- Evidence references: `62e0342d593ca3e3a35b920c91e7eaa5aa95cde25d0177566a32063c613b754c`, `fa4ede778aab5d0b6e455f24e7c3280553eda2bbccb8ae8fcbc68594c9112f67`, `aec4f98c3ca4ce4ec96522b09ca4671c17d15f54f338d0f3dfd945f76e2453ae`, `5d000aa19b22ceca62c4d7241804a5077f91d81b05b68f54a495ea50f5d95084`, `04e3fd180463b6ef4ae9fd4a662d9a05ba77b7514672b7059c83893b718efafc`, `6549f9e51b658b2e49af09803d6bb3f762e890deec2c66a72eaf0bc74f07fc33`, `94d391baf2e165f8f5045e8c5195af2ea9be7fd1128b4c33d3a6b92e459d851d`, `a8e061b87beb77ed76c215e9beee2ccf05943dd4269aa6b2d13922d39a8ab479`, `d0315a047b3ac2ae6fece47ade660e20b1b7dbca75cb12c2e0442f9b4bc52f35`, `a8b66b96699abb8e545e20f76dc09c997ffab7022b853f2bc8489cecc8717919`, `acd6acc1e6f2b0c2e7c172041b403b5ed506aabbf09685ddde8f93491ec5746f`, `7f6b29b621fee7b663cd91ad032a1053a7cb42b7757ced08f39cb063f0966905`, `2a02cad0aa99352e2353d24ca1127bb1574e29b9619e877bff5c6bfd059867c2`, `ba0a8cb59b9dea963653e7f537f0225fc746130b3a1c0e5a58e123f3dec4b7e3`, `dac07ca062b7a8b82daccbc10cd0803ca470053181aeb605f2a86aedbce9b505`, `9ec2860f46128f9da49eaf160eb4f26dcd1d855598196d33c0a71a1ef8d6a6c5`, `45e9d00c2aa5b7023a1f064357ebde2deb7472eb7eefb81da3809f9dce12669f`, `494c6f992ba24a782f8bbf9120de0587b87462f44c082bd2acec64d8cf569e18`, `a17a39a25ea0552e14787fff342b67bb6557afe7bd6b3c56c79249faf1633c48`, `d3b11c196a2998670c7b6ff3a90e916e2ec20e5e39d70f514a4d1273ae56e42b`, `189f7f9459b6492f2dc5d8ab42db7a49c0b82dcc14c443dd8d27a2c36950583a`, `f210f591e2fb6316d3b4ac7146d9df451d1de04314bcccb430e78db0f82f7afd`, `b3d615228f050a328625a2ceba707a50c956c6ce408883be1538ae9fffeb6fab`, `20ff299557f4eb9ce1fa60b18c7d738adc10dd7d6f4921736ac163f072118eec`, `a3aa9a0be86bbfd87859a8b645fd20e4cb18ef3379a7a1c0728e02f72a25795b`, `0158cdab57e906f237ebb3c3f50110c97f2d483937b960cc09e5568b7f7db72c`, `34d656faa88b2b64e4d66e048576e263c797247a6e41bf34d59007de269f4115`, `d0607c672621c9a62a66f7cb68d8ddba12b0409353353316037c0ba667e172f2`, `e161d9b448137f2335a39369682291c5f96c13fe5500744049ae3872ce0179dc`, `a6676cf8446a1a28e3a8906b3ab7aa2c95af2f5601bbe4a7eb761baae5df4230`, `66e78b759fa36ea446c02379f9936c3f5e2616e3dbf0ccbc5a41f79b1f36e6e4`, `28a63c7e5eb42efd9dc7a7d5fcba54a1c39f02f98cae2a6d16d546bd6d12a9fc`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
