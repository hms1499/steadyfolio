// Read-only spike (Task 2.2): pools, observe(), QuoterV2 quotes, asset decision. Run: npx tsx scripts/verify/pools.ts
import { createPublicClient, http, parseAbi, encodePacked, formatUnits, zeroAddress, type Address } from 'viem'
import { celo } from 'viem/chains'

const client = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL ?? 'https://forno.celo.org', { retryCount: 6, retryDelay: 800 }) })
const FACTORY: Address = '0xAfE208a311B21f13EF87E33A90049fC17A7acDEc'
const QUOTER: Address = '0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8'
const KNOWN_XAUT_POOL: Address = '0xbb469a28f64c72aecc7d05ca6e45b2fb1a63b4f9'
const USDT: Address = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e'
const USDC: Address = '0xcebA9300f2b948710d2653dD7B07f33A8B32118C'
const CELO: Address = '0x471EcE3750Da237f93B8E339c536989b8978a438'
const FEES = [100, 500, 3000, 10000]

const erc20 = parseAbi(['function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function balanceOf(address) view returns (uint256)'])
const factoryAbi = parseAbi(['function getPool(address,address,uint24) view returns (address)'])
const poolAbi = parseAbi([
  'function token0() view returns (address)', 'function token1() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160,int24,uint16,uint16 observationCardinality,uint16 observationCardinalityNext,uint8,bool)',
  'function observe(uint32[]) view returns (int56[],uint160[])',
])
const quoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160,uint32,uint256)',
  'function quoteExactInput(bytes path,uint256 amountIn) returns (uint256 amountOut,uint160[],uint32[],uint256)',
])

const meta: Record<string, { symbol: string; decimals: number }> = {}
async function tok(a: Address) {
  const k = a.toLowerCase()
  if (!meta[k]) {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address: a, abi: erc20, functionName: 'symbol' }),
      client.readContract({ address: a, abi: erc20, functionName: 'decimals' }),
    ])
    meta[k] = { symbol, decimals }
  }
  return meta[k]
}
const f = (a: Address, v: bigint) => formatUnits(v, meta[a.toLowerCase()].decimals)

async function main() {
  const p0 = await client.readContract({ address: KNOWN_XAUT_POOL, abi: poolAbi, functionName: 'token0' })
  const p1 = await client.readContract({ address: KNOWN_XAUT_POOL, abi: poolAbi, functionName: 'token1' })
  const XAUT = p0.toLowerCase() === USDT.toLowerCase() ? p1 : p0
  for (const t of [USDT, USDC, CELO, XAUT]) await tok(t)
  console.log('XAUt0', XAUT, meta[XAUT.toLowerCase()])
  for (const t of [USDT, USDC, CELO]) console.log(meta[t.toLowerCase()].symbol, t, meta[t.toLowerCase()].decimals)

  const pairs: [string, Address, Address][] = [['XAUt0/USDT', XAUT, USDT], ['CELO/USDC', CELO, USDC], ['USDC/USDT', USDC, USDT], ['CELO/USDT', CELO, USDT]]
  const pools: Record<string, Address> = {} // `${pair}:${fee}` -> pool
  for (const [name, a, b] of pairs) {
    for (const fee of FEES) {
      const pool = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: 'getPool', args: [a, b, fee] })
      if (pool === zeroAddress) { console.log(`${name} fee ${fee}: no pool`); continue }
      pools[`${name}:${fee}`] = pool
      const [t0, t1, liq, s0, b0, b1] = await Promise.all([
        client.readContract({ address: pool, abi: poolAbi, functionName: 'token0' }),
        client.readContract({ address: pool, abi: poolAbi, functionName: 'token1' }),
        client.readContract({ address: pool, abi: poolAbi, functionName: 'liquidity' }),
        client.readContract({ address: pool, abi: poolAbi, functionName: 'slot0' }),
        client.readContract({ address: a, abi: erc20, functionName: 'balanceOf', args: [pool] }),
        client.readContract({ address: b, abi: erc20, functionName: 'balanceOf', args: [pool] }),
      ])
      const obs = await client.readContract({ address: pool, abi: poolAbi, functionName: 'observe', args: [[1800, 0]] }).then(() => true, () => false)
      console.log(`${name} fee ${fee}: pool ${pool} token0=${meta[t0.toLowerCase()]?.symbol ?? t0} token1=${meta[t1.toLowerCase()]?.symbol ?? t1} ` +
        `bal ${meta[a.toLowerCase()].symbol}=${f(a, b0)} ${meta[b.toLowerCase()].symbol}=${f(b, b1)} liquidity=${liq} cardinality=${s0[3]} next=${s0[4]} observe1800=${obs}`)
    }
  }

  const quote = async (path: Address[], fees: number[], amountIn: bigint) => {
    try {
      if (path.length === 2) {
        const { result } = await client.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInputSingle', args: [{ tokenIn: path[0], tokenOut: path[1], amountIn, fee: fees[0], sqrtPriceLimitX96: 0n }] })
        return result[0]
      }
      const types: ('address' | 'uint24')[] = []; const vals: (Address | number)[] = []
      path.forEach((t, i) => { types.push('address'); vals.push(t); if (i < fees.length) { types.push('uint24'); vals.push(fees[i]) } })
      const { result } = await client.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInput', args: [encodePacked(types, vals), amountIn] })
      return result[0]
    } catch (e) { if (!/revert|reverted/i.test(String(e))) console.error('  quote RPC error:', String(e).slice(0, 200)); return null }
  }
  const dec = (a: Address) => meta[a.toLowerCase()].decimals
  // returns best route by $50 out; impact vs size `small` on same path
  async function best(label: string, routes: { path: Address[]; fees: number[] }[], inAmt: bigint, small: bigint) {
    let bestR: { desc: string; out: bigint; impact: number } | null = null
    const inTok = routes[0].path[0], outTok = routes[0].path.at(-1)!
    for (const r of routes) {
      const out = await quote(r.path, r.fees, inAmt); if (out === null || out === 0n) continue
      const o1 = await quote(r.path, r.fees, small); if (!o1) continue
      const impact = (1 - (Number(out) / Number(inAmt)) / (Number(o1) / Number(small))) * 10000
      const desc = r.path.map((t) => meta[t.toLowerCase()].symbol).join('>') + ' fees ' + r.fees.join('/')
      console.log(`  ${label} ${desc}: in ${formatUnits(inAmt, dec(inTok))} -> out ${formatUnits(out, dec(outTok))}, impact ${impact.toFixed(1)} bps`)
      if (!bestR || out > bestR.out) bestR = { desc, out, impact }
    }
    console.log(`  BEST ${label}: ${bestR ? `${bestR.desc} out=${formatUnits(bestR.out, dec(outTok))} impact=${bestR.impact.toFixed(1)} bps` : 'none'}`)
    return bestR ? { ...bestR, routes } : null
  }
  const U50 = 50_000_000n, U1 = 1_000_000n
  console.log('Quotes: $50 USDT ->')
  const toX = await best('USDT>XAUt0', FEES.map((fee) => ({ path: [USDT, XAUT], fees: [fee] })), U50, 10_000_000n) // $10 baseline: $1 rounds badly in 6-dec XAUt0
  const celoDirect = await best('USDT>CELO direct', FEES.map((fee) => ({ path: [USDT, CELO], fees: [fee] })), U50, U1)
  const via: { path: Address[]; fees: number[] }[] = []
  for (const a of FEES) for (const b of FEES) via.push({ path: [USDT, USDC, CELO], fees: [a, b] })
  const toC = await best('USDT>USDC>CELO', via, U50, U1)

  console.log('Reverse (amount received above, sold back) ->')
  const rev = async (label: string, amt: bigint, small: bigint, routes: { path: Address[]; fees: number[] }[]) => { if (amt > 0n) await best(label, routes, amt, small) }
  if (toX) await rev('XAUt0>USDT', toX.out, toX.out / 50n, FEES.map((fee) => ({ path: [XAUT, USDT], fees: [fee] })))
  if (toC) await rev('CELO>USDC>USDT', toC.out, toC.out / 50n, via.map((r) => ({ path: [CELO, USDC, USDT], fees: [r.fees[1], r.fees[0]] })))
  if (celoDirect) await rev('CELO>USDT direct', celoDirect.out, celoDirect.out / 50n, FEES.map((fee) => ({ path: [CELO, USDT], fees: [fee] })))

  const cands = [toC, celoDirect].filter((x): x is NonNullable<typeof x> => !!x)
  const bestCelo = cands.sort((a, b) => (a.out > b.out ? -1 : 1))[0]
  const decision = !bestCelo || bestCelo.impact > 100 ? '2 assets (USDT/XAUt0)' : '3 assets (USDT/XAUt0/CELO)'
  console.log(`DECISION: best USDT->CELO ${bestCelo ? `${bestCelo.desc} impact ${bestCelo.impact.toFixed(1)} bps` : 'no route'}; threshold 100 bps => ${decision}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
