# Morning report — overnight-mustache-repair-04

## Actions and totals

- Cases: 1; ready for review: 1
- Run: `overnight-mustache-repair-04`; execution SHA: `7cf3efe71fb134c85c1d395628d656c0160d53b9`
- Started: `2026-12-21T03:36:29.599Z`; ended: `2026-12-21T03:39:25.905Z`; elapsed: 176306 ms
- Cost: Unknown (not reported)
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: ready_for_review
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 6556 ms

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

- Attempt 1; test `test-a1-a68e64641e6f4aa5` (SHA-256 `a68e64641e6f4aa549cfb6ff37523456ba55e1044145fc1d6a8525ea16d82367`); implementation `impl-a1-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

- Target project: khatri-viren_kab-toota-mustache; analysis ID: `3ee15971-1345-4fa3-a8d0-98b773ba7958`; base: `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`; candidate: `ea28dd059cf2dc3f7c7f803e5206cb1adc264651`; patch digest: `8c11e05ceca1e31fb30f68446bf103ed39afb05e49c08a63173a9082b521cebe`; target gate: **pass**.

#### Evidence, risks and next action

- Evidence references: `13fa2aeb8d6e9727724a33446df103444e626e2f9aa3855c485efe7af8d411cc`, `4eb85b19d75cb6936d8451f6f4589076c56039935cb29dc5871ee2b42af1b012`, `fda9f652257e458fb62d8d2e0979ec8f8c089f9b5693095200123cb64c9ffa20`, `5c14dd7fa40a81433a4a162f171877e3ee04bb07883124a34232421db1c4f718`, `556451126f36269429da09c624d753f47be792f71ac3c6b172b581ab9a39a076`, `c43c68909255d10d49bf35cfb69dbf4ed68b303f70aefbc408c6b45407d4602f`, `2024d2f92097dc78cb868fcb078503ed5cc510b4b544dd3b06f89bb39a56be0c`, `5a8ee31cc7112ed736c7bd51c58ebdb21524671fdee3ed6cad4fa400e7457c09`, `7da3b5265a3ae7a6c673ee7b9a84d86f4578e7c6f1fb8cdffe8ca45ce195c17e`, `48499eabf16ccd544fae7b072b53c6554b78210103d3390f08e85b75a4df63b3`, `4523f581f6fe9264ecb28b83cdedc101c06de72414d123a97e41462fc2788159`, `593e26b9c5ea8b17c2c23d69830f36bec28f3e977067667aca59528ec65aa13d`, `4b0c9f50c6c5ec7a3611b9b8da30676239926b52e4a173a8fa3eab64d667e6a4`, `3bde8c46eaabcd20ff070cc303fa85e97eeffd78372ecc3fb885a9f53dd096ed`, `ddd3d65f160281043145f99c0169706a58c68aa9f626ab2c30bf708cc2da5aa6`, `6cbe1129142ee62b809df2a8d06aab97e3012b139b6bd6989d8ca486d68eb726`, `f04c772cb4accbb125f8a48dc14a30cb9ee5092eb8084843e71035fe9d6b7f4d`, `9134dffe9aba0e1d3d8734a94964ba547889da55912f96475326411acdcffa10`, `66407542a793879c345d30c1996f04abbf94eabab94bfdf6bd0515458b2bbaad`, `64a485bf9d942f684a28a362cf9e8efeff9fecf0ddbcf23d5fdc04531ab57c62`, `ce968c19dfbcd00427d5812ddb667228aa1e81af01bcc492494b6d704a446a9d`, `92654f13d4875cbf35bbfcc43b29a672f5279e649155258c4574cf8ce56c62b0`, `66bf37d3476dcb8a24d39319aa6480aed0a302fccbc8d4525dae08523d1f77a3`, `58b5b9a56615536d03ed0c0ed17ed6d0420aef56da56904a44178736206eb3db`, `test-a1-a68e64641e6f4aa5`, `impl-a1-4a724237dd1fa763`, `3850edd81b3a18cadfa3531dbac6bb5bda38bad32ae88415c12a452956e46d86`, `b6f1f601963a38ff981442d7933a3998318f977a601aefb6aad39e1830018f61`, `0dd7fa6657b88aa31d278f3479f5c20477e8b6c0ef05f01d78f4abd3f47055c2`, `1d6a62e56336b2a7808c666f2cc9a0b3c1996c640be48477450e579abbe49192`, `b8bf74fba24013690fa654bd467c5b168e4704025f60a0534967e5e0e78d9347`, `295a321b8dcccbe9b2a46be44143468ed30e7d1d6cf0a1dff2d9c4d291d4c31f`, `32bd365d0613463b15e4536c6ee1f80b222e5adca9ab88189aa0201ab6d715e8`, `f62abf5b5f5dd6ed2560c58bb64ab09dfcee70f9315f7278fb23a6b097a70388`, `b7a10f99f0478fe04c7a7caf1680c0c964c683f7a1a2261cd41d29611f745c02`, `3f6956699c3ec628aa131d8f231df6046e77ccf90868a1b092318e0ce2c56dbe`
- Risks: usage_unresolved
- Next action: Review the implementation and regression test before merging.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
