# Morning report — time21-mustache-01

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `time21-mustache-01`; execution SHA: `7dc123f893427698c97e140751f01b96234cc19f`
- Started: `2026-12-20T15:46:28.476Z`; ended: `2026-12-20T15:47:01.204Z`; elapsed: 32728 ms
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
- Investigation time: 7045 ms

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

- Evidence references: `769d349ebaeaf99c173330b4eaf307dd2b2d6507391b7c53336bfac09a5010e0`, `70f6f494d716f7420e7adcd1035e9b55e0a373c49dbe545d6279e28196fc928d`, `5bb1db90701ffa43373a02f045c4673d03cd981f2a176b792a4cfcdeec3a3fd1`, `f8c79d3eda4b69fd70b17b513e5959ee3342d3eea51627257eb23ff7a4f08363`, `c4c426ec5331b31e9b081198ee808a8186041a8168bf4d72a571001b9d607eec`, `3bc2fa53682875efb10ee5bf9372b971e1564b081ed0cdaae6638387451ae39f`, `5cc06c6d1e3e4b30313afdaf1559534a5860622ae59b7c3a8a015fa9887e86b8`, `b0759d85064db5f34d94cb0e5703fb00174e3fd6017d8d105188b0fc55a945d5`, `850275090dd3e13bbc78078be35a5857a293159a75fe5add7f54f3cfc90e34dd`, `46209cc73cf25f4d7638bce86b226ec68cc3b0bfaaeaf6b3005c5736c5b0c257`, `f04c772cb4accbb125f8a48dc14a30cb9ee5092eb8084843e71035fe9d6b7f4d`, `ce649184c9272f2193f1c166dac6a2deda725cc305fb75ab4f9f3cd052c0076a`, `3e8761a14c32ceeb83662af7999b93da96a16ee5d716be279f820fb22f690d3f`, `9d9e012c90baa8af4c240fa05f49854752beeefd81a17834ca35ca824b2bf05a`, `baa3fdc80b829677a9dd73616eabfe8ff536a232a0de12d16223377e24260e91`, `922a42e2a6a18a45054e396716536e4d09d036d79d695988d5dd35a02f140053`, `12b78d580dc002d642443e8cd15be454dd2bce3aee15a6b3baed66a2469d6fb8`, `1f44fb094384493332db306649f64e6074620cc25ef286af027bfcdf7d5e8111`, `77be0c6b5de3902833daa9c2034a1526e94d4d9d9ad06412c1e2c8f717d9afa6`, `5d3f91899a79dd6ce127849c6580339392be51c072e2bfb14422fba5591ab774`, `5ec24b79c09de5615e2bc32a10eb1a21a462250a7030f25bff70096b6b6fb2a2`, `8a97b234dee5da5c11265a8e9fd4efaa45ebd684b5558cf4d287277bb7864c92`, `b46614c784d3f95f2985a2191e484840bb6f7e7dbfb051b18e0863103db700df`, `4e25a6e9c7a895fd06bec000d888c0c2e1e9bb8842d2f9f80696b86aa61b4ac0`
- Risks: usage_unresolved
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
