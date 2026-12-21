# Morning report — mustache-model-repair-2

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `mustache-model-repair-2`; execution SHA: `1ac808a370cc13992fd7fb932327a3c2ad37b343`
- Started: `2026-12-20T05:56:19.522Z`; ended: `2026-12-20T05:56:56.062Z`; elapsed: 36540 ms
- Cost: Unknown (not reported)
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
- Investigation time: 5601 ms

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

- Attempt 1; test `test-a1-3d2a848d429e4802` (SHA-256 `3d2a848d429e48022937e6ceb5caf87ad61515820af4e823712ff8cbc230887b`); implementation `impl-a1-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `b60c1c4dcaab3cb52c9a494b63a7325d5fced910cc62b692f1aed5a3c5e883e7`, `c7e859f84a9a9775ea12ff3c2472463de4d7840856188ea6a173652db933ec88`, `469cb825b456eec04c60ed02198884bae820e51ec01591f797c768a697f18c14`, `5d61c9cfe4c933d3e18fbbddc68f7be8ac7aa8e10f76e27b49ec4c7b582703bb`, `29264b0c238a0261a4082c07c3df1a67b48f505df332dca44eaab1818f1961e3`, `aa89dd0d138a742ae6904d7261d775b42991818bc9a7b2be63117f7dfa77c43f`, `0c279010ec8ad5fc07062b9652aeed4a551cf38bfdd1ed77e3a51aa335cb1d1d`, `dd56e7764deb4de36ffac3e50fb863452d98a3399c8d401badcf844edb2265eb`, `ab23be5a6e2ca2adfd6f946e0996b79780c58216f1652efc7d6fdc1f267271cc`, `44f56454d2cdae18b0e50dac4fd88b61b273052aba8b7504a3713c6ee503226d`, `4f9d5e22300de20d0f6c373f31b6dc72c1d42cdc9995ea2d307d2ff338bf8ae5`, `699d3255760c5eb127b9d638cc9ee839deffdd723edf9e7519f2564dec25ea41`, `047a2ed72d681f1012233866c7b9d80640aadde764ef2aaa4e3c3871f05c72dd`, `ed8b3d7b768235c3b0925a103ace8d4bcfe06babc58d2b7ad6ac33fa780cb8fe`, `19f2a4a5c6014e1598f00e918a6ed21902a749b61768f20a658f9b9e6df60e5a`, `5dd59a73a953e1cb4bac21d194c2bdff8c1bfee0ea2ac0f6ffd96a779d2dfb91`, `6363c5d353f1f8674397483f2c16657a9da86c59fdd0e151923f903eaca1eb78`, `8361fa7d90815f846d431577e9ac32a6afce196285f50fb77841d5877fd88742`, `1129e6ae270c8a0d8e104dac7cdc5327bbd890cd75ee1b0cdf2d58f284e78c0e`, `0b5e7befbcfd17ec5526ba57cca102c28cc81b884a99269506dc3d58e615550f`, `1ee070c75b8432502f1667633aecf4bebd2a8bc8160c65ee3f71c01038d1a910`, `f9c148c8ebbe733b3b1919f7a967aeb7e161e3f1493437ea9cf34cee909a0f7e`, `733fbc53ed9fda61b68f470269fb50384efa2d34d12c83b6add7725f32bdebf8`, `d900b9ffd7e0d26b1d0f9382fe688f6b0107273c8b0f9fada4dda2be54681b76`, `test-a1-3d2a848d429e4802`, `impl-a1-4a724237dd1fa763`, `3274bdc3f0daa39000dde1a8c110eb395eed09db1d63fb6bc03141c4282d3429`, `c0a8eb7589fc346838f062a996c4a202c39b11134173e323fc1b767de59f33df`, `59c5ce20af65808d0edcea0c508777f43ec04ec044b261d40b545585a5b8cd8a`, `9882f0d396095e6079a23ee1b69e90c5e102e734e7d1bd1b9fac6bbb2a694f5b`, `5afcbf95dc7921c3f827f3c139d05919dc706a8f66b891772dc36832a7ea2e36`, `d5c00e8961bf0c6845978530baee6ef0bc31e665c3cd9653c4972c33ec8a3edc`, `e4e3e7aaa4225b4bdfdf078a41cb4565cef1360e75cb90293a5457987b9b9e8c`, `485f0c7b97e37d7b4239d8dc4194d36ceac2d6e395d1258dc7c25c18ffb4c6a9`, `81fcea5917c5e04536b69492797e327aaf065cac0a24075a8a491acbee80adf8`, `0dbf5be17a15419a12ae79b9c657d32957465f46d47249984c46bfb13dedaf3f`
- Risks: No matching target analysis.
- Next action: Obtain missing test or target analysis evidence before review.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
