# Morning report — overnight-mustache-cert-01

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `overnight-mustache-cert-01`; execution SHA: `7cf3efe71fb134c85c1d395628d656c0160d53b9`
- Started: `2026-12-20T19:23:58.460Z`; ended: `2026-12-20T19:24:07.272Z`; elapsed: 8812 ms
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
- Investigation time: 6167 ms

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

- Evidence references: `fdfb38e97dbb20a24e59a9fbbf488987d5fde76418349894e6133ea24cb8eb1e`, `96ae900f7dfacfcd66b48bcf2887c9f369330032319030cc0f52ad3b614a6a93`, `cb67a726e62829108034a9f8d6b039e0ce7257675840361acc0a658b38e65310`, `b584dc480a6db2aaa3182dbb5052be0fb9b9c53e228351e0e3744e3179123610`, `340e175161255cf6f1919bb1411b0aaddcc2b00050cde2af18fb08023b8610a1`, `6a9bac0c6c99a667d1bca08acb8cd1d34dca38a3f02630dc417f90dee281efd4`, `d1d02d235756eff8624643bc5487a3e060cdde12a30119cb571efe7780c2b156`, `416683920c4bb8ce1e94066ed772899e94282a0973c0693391ca6f7d0ee5ddf7`, `4b730d11a343018392bbc7ad70d307e0e79021fd5e7ab5f9c9544b35388ada54`, `cae8b5caafeb1583d1a488896cd4cee4b4fa7d1f486100de2bc0991f6751c1fc`, `455701f6b433534b4be73e4ecc1be80517896d2984e8bf80664c47a5b22ba217`, `19659caa962d080efbfbed5154b85b65a5cd70f6f2ca0866d279b4129d4e81f9`, `5f1f110b5a3120342e8db67533a5a5d55e5346696462e367569813c44b329bc6`, `6e4cae1329cea7d5d113dae3ac1421d2e2702481add241b1d40d61263cae2090`, `9664a5e31942d5f6f77008b4326eeecdcbfbf8aa8b6e50d1ed75271cdc1d1afe`, `4b0f6d7f1d0587003c85afc69d7fa68ac1dadd5f66bc3c7436d6c910f35b7d17`, `26965d4e03f8d8d285316a29ab856e4c4c632751d36d02f240112972649f5d13`, `5af847341ad81785f79b718af660e2a9cb3abcde6f47fa7f13f8ac8cdbbfa67c`, `bae33520f7444c693442ce8dd82d7591306003cad410511cb08f401915dbd797`, `2eb248c41e2f26d1cb368e3ba0a8fce6b6cb0ff862728060513568c7c74b70f0`, `13b53fc7bdc21e46e06c4c8a874d44f2f8e50fa07303c1d01e04bb7398729778`, `4f6943bc3bdfa1449816514d793cbcb024b436db485582a7bbd21e9a0947dc60`, `947f0b6dbc5481fcb94ce628a2a6620d5bee3ed11cc6047438aec8f00364a2c3`, `cc24f4245b24eef221ba6a0086cc838e660cbe4836d25b86c377eab170ec35de`
- Risks: tirion_nonzero_exit; usage_unresolved
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
