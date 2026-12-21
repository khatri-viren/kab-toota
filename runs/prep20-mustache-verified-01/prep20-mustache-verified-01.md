# Morning report — prep20-mustache-verified-01

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `prep20-mustache-verified-01`; execution SHA: `500efb94fb9cc7110c94fc1170f771b7f3ecc762`
- Started: `2026-12-20T07:15:53.368Z`; ended: `2026-12-20T07:16:05.073Z`; elapsed: 11705 ms
- Cost: Unknown (not reported)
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
- Investigation time: 8854 ms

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

- Evidence references: `aa18dbb2fde864464a1b98fcb1813dae93c2d6d0da09a67f9fe5e8f60abb630a`, `caae8bc848dbb62ae374d98c985b043a28d06ed9e03d4304ce664934c2b8b869`, `8d4103259c041147785c8ffd4294231d9e7c047b39aef98092af50d40b0e123a`, `d34883bd53b64bc684535c9d1e194b4b75764ec1669da59e8ef6bbfe1652d841`, `c0361c71b23ae028ee18fbdb67902007ab38d7546bec2031b2693ba1f8c423dc`, `a80cc893a2b785a4a9c68820b887dc2671b4e7bdd6831b2c26e11ad60e76d41d`, `1a6d9085e5ce4c000f9219eb112dbc9870cfb709515964f27d655ff8196071da`, `ef0011976f139122d2cb60a99581772e477ad3b27b40ab051d3face40275c96d`, `7659f478c177ae3ba45084996e403ccf3aceef83d4639d9d59b06b21ab4fd27a`, `e54671993fdfe8f23c4362c077e4207507b4b91c5f22ff6eea68ea7a64986936`, `1a37449fe030f37e28e0245fccfcc6acb46ff31d12ce8c1516ea75016d51e298`, `9db5d0454bbd1dbad50acaa6acca670684b8775cd25287d29f5796ccaf47459b`, `3259684bcd6034cdc71ef496a5081cc49c8bbf14c092ae30b2dbcbb3123aec11`, `4b0d0992d236c67e0c9ca99ca29c42ffb5d8c401830c21d2589991f1ea4e3be3`, `2f7012fb7983fda37598ca04e6cdfcc248028dd398adedd745c520f1a7e2e5aa`, `295320c002beb475f900b8c32e8e1d7535e2fdae783e3a57d6d48fc799e21603`, `0e7f61b3163827dc68bb4651a44fdc3798b1859de2302d5b7892d78de2873637`, `648eae4090d00f8c17744a25db64afc1ac3a2d35884d469c0c2f8ae9c9ac638e`, `dc517ce91cedcb25ab168ae33ebdf2b8a460d115529f2d32f76b75cb3cf4d27f`, `9fdcfdd27bbee1f2184de05e7d7088d5b47d9bec8d38fa879433a987ea1c7129`, `2e5cc42d8e4c4aae52560552d1bc13c6c130f84cc3a85208fdd077bfb4f85ce7`, `37994b890b58bbefcaf311f3e1618f81f02baf5b27be381d163031d0f1d760da`, `8fc47dc7349c9a19ebe86f3b57e38c26819022a896af0174f9de99fb558456c7`, `72f450a819a25f25330b7b338c288a7ca2f5482d34c9fafaf10b4c2b2704bbd2`
- Risks: tirion_nonzero_exit
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
