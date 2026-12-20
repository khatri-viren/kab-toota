# Morning report — mustache-repair-rehearsal-1

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `mustache-repair-rehearsal-1`; execution SHA: `9cdda0c27f38e930accee31efbae07f93752ef4c`
- Started: `2026-12-20T05:12:53.253Z`; ended: `2026-12-20T05:13:00.802Z`; elapsed: 7549 ms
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
- Investigation time: 5405 ms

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

- Evidence references: `4dc465fdbaf3cb0c32bf5aa5640b607288222918ad589799e58713b0256af82a`, `d56d3f5f6659f7bac7716cbc051da982fa075865df7857920db0c834ecb8c5f7`, `8166e1c1bdafc4f8ec9a98a98a6bc8a4cdbbfe668d51c4608d164bf74259a3d5`, `9b14d5123a3e49984dadb65f2213a28e113e00354f577c8960bd9b19ed562fb6`, `77bf8af1db17bd2837027120b025e5452644d8c2d57502ae5278f58a16ad3467`, `4d6cb18753bdfc5efcd1584c82af524433048f71ed21c62526d44e7821e52afd`, `8cdf80c925193330ac6d18058d18273cda29ffcc345722e7ae9211482bbc5b60`, `640227a3610dcd926165a6a5785ef4fe318cd3c074553f1512e6be785276e7aa`, `28a26423dc59b381972e895169d027657b5deb4a396e9853bb34758cc8a4d20c`, `b41fb504e6165dac8cf8178825b46ee42505bd6bbad86e4c2f791c7775fe55f4`, `7ce4efb580bffe29e93465b1b31826ed0a9fad84d36f84e7e0d2b2796e3f96a6`, `a671f08f5fc568d3f228350bb10c075e97facf881677ee2475f004c15f86c4ef`, `512ac3f5d560eaa0162fe63bc76971f80529225f2629c93298e5a67a16878bd5`, `9ded6a4cd0e50e6030f3b25d284f3338595480b2dedb9b33b3814ca50957194d`, `554502c428ed2bf25bd3249553040408202488aec8815278ab38ac0ac4ce7922`, `979f6c78329daf7cf105fd30d73958475ad1dc264905f5a6b4d16e5fc47bfd49`, `0acc8d732922d7ebe5adc5654133858a8c4268efab039e4b7221fe84d779f8af`, `5b0ac3ca8a07d4608f9d514f8cceb9af145714599b8160c3f33341d9e0cea087`, `bedc55de86d7f87974b84c2a9ba5bf67120b24d43991dbefa87d0a33c1d5feb8`, `16d14af362cbd431ec52c42373db4f4ce54f6db3ad63b15fc591d3e8bbe4cc69`, `659002e28242245b2680096235d54283e779eea5da27e8bbe20f87d23d6ed35d`, `19df1baae740c65144ef4e2cd7e25f7dcf6d4719af7361e8e54a4e9bf3dc8691`, `eb436576ee1373b19a09916ffca270357f4e362ab718e9c04990d5ffded664b7`, `5d4511e389fb139d9f0a05b5774b099fd32a999f7aa55cbd897aa2c01791cb30`
- Risks: invalid_repair_input
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
