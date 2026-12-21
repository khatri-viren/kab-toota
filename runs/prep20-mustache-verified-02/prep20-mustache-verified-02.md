# Morning report — prep20-mustache-verified-02

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `prep20-mustache-verified-02`; execution SHA: `500efb94fb9cc7110c94fc1170f771b7f3ecc762`
- Started: `2026-12-20T07:16:56.937Z`; ended: `2026-12-20T07:17:32.160Z`; elapsed: 35223 ms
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
- Investigation time: 6705 ms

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

- Evidence references: `5c789089bbba834238590a452690e5286b16a2366fb77b02510b6bd6b4c48316`, `3071c9a3b32bee755536a43a659ffc0790ea17bc0418dd2efc45053d20d6949f`, `79223609f6a45823f97c8a30c7cb60c91bdec5751c66ea5a4308783981d5c631`, `ffb2e7365d9b8d1422065080ec4be57a22bb80937d8c63903d525cacf5e6c5f2`, `d4fe143421ab4408d5b6e21e47a99c599a163a48776404e3344cda776656fa78`, `96ac278934fa4d3a5943bc7db909b93c2e8851a19df186de5be9927453b6e772`, `1e0227dd9022d7a76a9d79ddd80f8514e5b16db5a64fcf8cbdc9798de6a8af8c`, `ed335e1ebfc844d2facd8d1184f8ecde455f2a0a1444d416c27cb46185c80ed8`, `04656f02108d52b128484a2432d8efa47cf5dfdcff5df863250876d967a56c52`, `314fff213aea244a9c7e169ed6814e041f5a3c9c3b9c960683576c2aefd60168`, `3303f2d9fb7a7c4a964e9bededbb77562901a391b80c2c4813ef508ba22e81c4`, `9eb7140b69d993ffd9e6bd98007f0940cbca04acafd932d4246141f5d8d00a0d`, `ed58d7c1caa69d321015e22a88b387d30ab255d5b8126d218f777a6518ea7df6`, `ace44fa342cc7b57db2ab65195a01d1d6bde994fe30b0e58f5dee82f6a9ea217`, `dd19c619f8212947dc4023faa17249cceae8d9e5cdc48e94a7e5055ca91f8b05`, `ac6a1eea63ef25e3f5ecd7e3d9f66c5445b38a47d48372219945d25b915b1632`, `520e454f48d5f69cfce039127e18c04ced45a98b2d7377126475f972b6e817da`, `8750dfed2671ea7aece406541e6654472ff51483ed5c1fd7ed7fc9d43e60701d`, `fa277280267c5e850cd542693991a42e354404df12972922fa3aab16ba69d608`, `c00db97f11f307a637d996bb43faa4ddd161550c21675fbac24c7acac0a6bb08`, `611b5a02a529dce44878836a951838e4d5b2e899f7b7a398ee6be8a2f79a101b`, `e2fc14705f27d07704d0b75081484aa47c427fc4bc7640fd502bac6cad6242d9`, `ca0cabbafff0675a63ebda09c9a60b5f63d0d18f4dfc1512f99a4451cd444215`, `65f1c0d9f8ee8115d64704a9a2900a0f6f728020a02cf2a70a116b4f32d182b2`
- Risks: budget_run_limit
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
