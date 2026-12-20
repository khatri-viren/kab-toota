# Morning report — mustache-repair-rehearsal-2

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `mustache-repair-rehearsal-2`; execution SHA: `9cdda0c27f38e930accee31efbae07f93752ef4c`
- Started: `2026-12-20T05:16:26.498Z`; ended: `2026-12-20T05:16:38.800Z`; elapsed: 12302 ms
- Cost: 0 microdollars
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: unverified
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 6022 ms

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

- Attempt 1; test `test-a1-bf382d3154c89374` (SHA-256 `bf382d3154c893749c14deed25531c092e06315c5bf04a0ef3356c6cbbf3e19f`); implementation `impl-a1-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `85d841401b4c9194ca29f283581da9389e68b41d7ec352d16fff949109c2e89e`, `8e921b57f4bba398fb0de8a74ea12f6e724e898c28b7854c81abf5f28f48967a`, `8cb0a8d24f505b6f8a6b357e536e13ed6ce16804f19dcc29af8ee478f2c40b9a`, `13273107269f55ae742864cc555d42c380c62f20ff5c6313e8a14be0c065bbeb`, `320bbb8d53ddd8fc6e12dbdc2af2760486191acdfa10025486af0a03b2022867`, `6995e64595db70d42e45bb39cca3a7c7e12a5ea4895a4b19491caaeeabddb74e`, `8cdf80c925193330ac6d18058d18273cda29ffcc345722e7ae9211482bbc5b60`, `f6d8deb8342b3ae3a28aa2b2bb65c5f86a2e23c54bd2855bf0a7e4fe79b4ab31`, `8301b637a49a2f8367203e9f688917a7e4d99d46aa2dd3a59a277d63d3acfdc1`, `6eff17c393eee348152ae003e128c4efa7038e84b2e7e3cce8c55a602497ac62`, `6b4ec0aa3f87e9264634bb1bd0b9a212bf1f5097064f4c800a0e10591ca425cd`, `8361fa7d90815f846d431577e9ac32a6afce196285f50fb77841d5877fd88742`, `e9c9a024fca7466303e2a200e729b0ce7794bb07ddb48b4f94f73803833d83ab`, `9ded6a4cd0e50e6030f3b25d284f3338595480b2dedb9b33b3814ca50957194d`, `df3b503c1e1f47c8ac53ab32afa65a37b8cf388f7ace393b826732be034acc61`, `41cda57d45755dfe4d9952c3028efb3d72d1ef6f38906560cd383e71c02f2e26`, `656f9817ba87df0cc157bdb3f54cc97690ede4c23603f9e2de003d00286746b0`, `5b0ac3ca8a07d4608f9d514f8cceb9af145714599b8160c3f33341d9e0cea087`, `554502c428ed2bf25bd3249553040408202488aec8815278ab38ac0ac4ce7922`, `2076b620ef1f5e9fb43764eb5e122306d7836367a09d526a19cef48e80bdf3e4`, `71b642cf5d25a220e5ac4b083791a5937dec6293beb090c2efceec190d64bdfc`, `17263777587c5b1001a5040cfd6f6e96a0c90adff1623b5c89935c0d937e0c4d`, `416d15fd9c2b185944a2c68a22b62f5cac482510310b44956f064d958ff935f9`, `7a5a72cff4a3847472fd4d37122c9d790444bb73f8de4cf1b37eb54fbf5713c0`, `test-a1-bf382d3154c89374`, `impl-a1-4a724237dd1fa763`, `0155adf314e6b0c8c701e29936eca23c1ccc306e28d99831857df643bd652e8d`, `95b94e37117aeb824269f805b1c96963bf3d017bef198bb25155b456f6ab69d0`, `e2066fe80ed8042033cf1a3b58ac3ca623e1e5d37916c87505c43a7f4a448538`, `adda8f8415bce9306fb7b69bab1c34c5388773a30dec8e7fc824cfc5c18f9e5b`, `2be28c3bebf2bcf3eadf87704cab1bfff337783ac64f34edf867f267b5119dc3`, `b4fd7f43c8f89ae25cd20d45e7b19ba3895d73fe2ceb4b6f0f77863a2b7e313f`, `8dca6eb93b6f8c1848f46341d1f425e626c1893e8c073544d0fca13ea960add5`, `d53a8f470eadd757ef11720f619b37d51149b5b819e83c835b1b69df00b10fc8`, `b0d5cf49b7efaa74acc153dcd8edf71f4e9f178fdd1b0ef27ef25040bc043e1f`, `398950b87e7fd20c74e3f120482f403cbb48a8c01acfd40a198fa22aa01946ef`
- Risks: No matching target analysis.
- Next action: Obtain missing test or target analysis evidence before review.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
