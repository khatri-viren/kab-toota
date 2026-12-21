# Morning report — prep20-mustache-diagnosis-02

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `prep20-mustache-diagnosis-02`; execution SHA: `500efb94fb9cc7110c94fc1170f771b7f3ecc762`
- Started: `2026-12-20T07:10:26.040Z`; ended: `2026-12-20T07:10:35.212Z`; elapsed: 9172 ms
- Cost: 0 microdollars
- Interruptions: 0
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
- Investigation time: 7205 ms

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

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `90780a1d56dd83368feb0c2428f35735c1cdceab86b335ecbb613c58e767ec8c`, `f23c8c6addbf5246b4220e299a2467b5229bfd050bcdd24ef44b0a8778d60a22`, `2a76f8d430a707989a0422fa20d81b08f96f9b2f87c9ac9f9e0c4cd49f9589db`, `1d9a5fac046f584b11a6c195e1194af71b97d44fc0012a59b597f8e52ee65fb7`, `1e0227dd9022d7a76a9d79ddd80f8514e5b16db5a64fcf8cbdc9798de6a8af8c`, `e838d97454eb802b1c6573047d86dbf6633c73a77fa78b13ebf799c4ac5a1a16`, `b7aff04bf688862fa21094972a7cadcae43b429624b255b885f17786192479b5`, `d30cdc8e305fbc242a86a01fdbbea574cfae03e721bb3892832bf4a510a6fbb7`, `36158a6af309b6d679666ed686f5fac83a11b130a57a24681b0aabb1576d4680`, `9fb39306163a6f8ac9f551456e2bba0de8dabd41f4ef98ec73bb7346b5e9f045`, `c37e4cf91e48d13d085a572a658fd9cfae838df1cc90efb0edb07d70da93dd03`, `0ce61b3dbb418e0f6669637483b0c24471407c14fb90f3ba1530c17c1d3e6c77`, `81fea816e04e68a756635ecff5d11c311aa83ef0860eb49b7efaf5c7b07b7507`, `3702f58e63f3555d175dbd2767f70d3e58c4bdf153f02f2612a0d739143c3ec2`, `4177a159e495bf9084bacee4fa51b68b3fef42f628cb283dde05caaaba569370`, `b245ace66819cfdf4b09f4302ce4cf5c88c0bfffbdcf32dc48babf42747a2551`, `1327ae0aff6d276f1173d1310e7457d3a5747c412525f8dfe00387f8057eb10d`, `d628660b5cb13d7e4ba893bfd70fdb78cf2edb8350888d77fe199df94182b599`, `848fa6b03f14f26d9ad4d8af09567d65f5e5226cf2a71a5f8e6a842319dfd197`, `c5157822d071446850ae0115d54f0b1c7bca7672a228a3c0cf911364ed16e730`, `30e7ca8910248508d94218ad16d233daf52d2f05c565fe479dadd9afa32bbca2`, `3d5a6272928f64990ca4c563085070d8b283daf41cca8627b3e73e0fc1f3c2ad`, `6150ef0bdf1d2648ede25c256ec0836eb95078b6e6e3810355b616cf2b72a139`, `ebc77697ddd47957b1456ae8f873b92b83bc816ed32701757574d741a3e4a584`
- Risks: None recorded
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
