# Morning report — prep20-existing-diagnoses-01

## Actions and totals

- Cases: 2; ready for review: 0
- Run: `prep20-existing-diagnoses-01`; execution SHA: `500efb94fb9cc7110c94fc1170f771b7f3ecc762`
- Started: `2026-12-20T07:14:53.519Z`; ended: `2026-12-20T07:15:13.826Z`; elapsed: 20307 ms
- Cost: 0 microdollars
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
- Investigation time: 9061 ms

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

- Evidence references: `5f75c3021dbab8105cabcdc7efe738d9628bb187e238619b6e3c9be45e06c20f`, `ecc70e9b5e849c3cdc535fecbd40379f3ff982b8cd3e9d7c2b707d91f716517f`, `257fcfec6807b422726e0f176a0c2909623178d10e4a4b11a89cae961ab08e08`, `73aca8b6c020c0c2eeed4cd389c13646613258d0b51e7864f48a40c0870fe676`, `7d20b7b29178f89981b924a87625cc41ce08643fc3825edb0a106c45c556eeeb`, `dfed8f03381f23e97d9b3b5674a606acf8197bb793c27f6385f4d02d7d88dcea`, `90e685c6473b37bb184184bfd3b55f8b9523e9a1bc6b8907270069cafeee6cfa`, `764155aa19dca12cba248a061dc0060fd97c0f8bbcaa245306381df7911383f7`, `3cbe9043abfb78ed757e76589b198c745fc1434f42e79f792453ea7575b12bb9`, `37a3d4f3d328dec6d83c481bf64cfd92d34b24c4b40ebef277dea37df5a2c31a`, `6104b17acaa9499b9dde095865214aca2ecbdb560485b24f4f2344369330cda7`, `b41696e476ea6feb06e061e9ddbe4636fb2ec965ad74edbeef7a9928d529a253`, `90b613fe088d6b269455fce8eaf12d9786d23ed6d5bb9b63d095b1a39a3aaa75`, `59d16103fa280efe2a27c1468d17c0b8866658ba2e96abec326413f6e43f8666`, `00d15a6105a246b3494d663e148e5713e45190f66464fa7b4b60b0385347fc03`, `f21687221cddc10ee2177344d4c2c738a92e47f8fc5d4da41594dfa5e19f104d`, `e0f2ccd54781d2a7160c14aa77bf47ef7b808dbc260299042d04b735e0c274d3`, `49d671fd00c06e17b119c102922fef99745123e2aec8ae3ac78f622dcf477660`, `4eb8cb5987309e9125803535fecd60a71c4cb8e72bf2075a05c59a5df1815294`, `f9358f784dc57c75e0b0999d1b3aa154b04c909e70aac1bc70102d7383e93481`, `a6082e11380f1ddb78d777bd4f5c13bbd27f24e4530f09ae57500e200a3375c3`, `e53b63fa0875c8a1587bd4d091727856a36b8a971336df6ef8fda35f6aea66a3`, `802a33c5c7d76d87d5b84c8d58a0d48b88beb13e0479f6d47d86ef189fa74a3c`, `ac0f8dfbd746ba876549d531e1aa2036f828e10ab7d1095f208b51ca22a098e7`, `de2e5f7f05c38e1a1f406322b399b2baf404bad8293909c5913127753b404126`, `2d0b0e37ac0ef0f07d56e4d72f2757c3d0a46b2f4d7d46f914a683611d595147`
- Risks: None recorded
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

### underscore-shuffle-string

- Verdict: identified
- Decision: not_attempted
- Interval: good `e4743ab712b8ab42ad4ccb48b155034d02394e4d` → bad `cbecaf0377a3fde1e25fdb3d3138b27466bc4eb7`
- Culprit: `<redacted-culprit>`
- Parent: `<redacted-parent>`
- Candidates: `<redacted-culprit>`
- Investigation time: 7139 ms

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

- Evidence references: `aa6c23aa60476cc5d07f5444403a59fc23c307404c6fd247262c19bfc5d334aa`, `2b7fccc3c4351389f2dd9cd0ef89690f016dc5064700e67d132eeea36a39411d`, `5bc337cacc33c95a2758813731a37be64db2b10b86a594aa61ffe77b0caf36f1`, `923778853045f0b0203247760fc5f359ee59d3e4c0bd5a50224385e0a002437a`, `53acf60b7218d30bee8eaa90e7d16f01a0d854694eca5594b638c3b45be92c39`, `ee658e406afc5ed886484e882a618435c56aa7d7792a76b5c947065a87780182`, `b16a8a693da31eb7ad42eb9d4c601864bb4cb792a22c41d016bd31bf3afe2f1d`, `03c8fad1ab298489dd045b3c2cc4eb60a5803060f12d5dde80662e861116ebfa`, `ed48e79e3b156b28180dfc93d0fe531b325d0a97201a3a6cee844d8e2ba374aa`, `8978c66ceb07bbead267ef858cfe96afaf6da0d2a355d1d666f4a011abd7629f`, `9dbf87c59907c1950a38ab5a0f9c0bba0009e61ef7aaab2ed1cef5a0e2dd23ab`, `e0b0cc43aa92aa54195b4206f500212742d00e62bc81370c6035451e3487f807`, `3b9e5f352fa527ff88b00d2f20572e705ca29ee5cdc6e7ef48869c8fdedf0ff6`, `0f21907d3fbc79d0f337ee5cfed279019d2826379b8619d417eede3c02c239b8`, `f95be99ef45ae30335ca9f6ad91ad1eaf7ee664533b152448f72d9ea368e2555`, `b500194794e7eb64b22407c8efba99a6810f7046e2f81365d625379f5612e6d7`, `2ee8b604663d6464f84fb9f2b8c296802a96138b10aecfa3bb887146de22a727`, `441b68570e58b28373aaddd05a8ae9a1dd54ca7755cc8b34e3fcde3d56088ad2`, `6beeea037127d1ec19c9125dc4fcb44346a68ef85b3b735811fa9c82bc1efa9e`, `47e5cafe5610a7cef3085825d86801af5d1481fc145ffaf58b03938d5d18f2d2`, `01b71732df53a127b9d8a9962d768ba57dedb2bd266eb83998b7c74a27a8f041`, `8db4743f10fadb288acc4c245dc850a9a443ec2f1388164ed776b35cefd0986f`, `33471c71eaaf69c544d2a5456a67532f029fc1701ccf16c3b560055c9f99c709`, `ae886ec06e1713651e0158ab320edd8d2adc0c192e55e5df1b9af2281deab92b`, `d704296d4200c0221f0b8e3f441aae256a6fcbd2961bcfbebdd971bb1988d3fc`, `2179d8a84953e9b1a62dd6eb4559c7e298d12656a7fe0c2d9173cc2049f33457`, `a1ace858dee6fb290a21ee2cda041c3c74c3ce1dddc9dc16e5039d950866d683`, `14cffe38d8f77333d34c9beaef16c9e0bc777ddf385cce69ee4aa2d015cf2b0e`, `20fc17475937e205d5d17cd375f5d2d38d86f891d149ec2c31b16acde8fe1507`, `7f34f83b6079ee2edbc3d95bf3a7b70b93dfccf66890b244617b479043e5d436`, `5fdd74285968a6fb9829b97205902ed6f0073e31ac073527bb17bbded4e6a978`, `1d27b7b62dfc65b44998af5c73863edb7e7165bc1ca7fae9011dbf13304f355c`
- Risks: None recorded
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
