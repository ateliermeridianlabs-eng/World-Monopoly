--!strict
-- Luau port of src/engine/rng.ts (mulberry32). Produces the exact same number sequence
-- as the TS version for the same seed: all 32-bit steps are done on unsigned integers
-- held in doubles (always < 2^32), and Math.imul is emulated with 16-bit halves so no
-- product ever exceeds 2^53. `state.rng` is stored as a *signed* int32, identical to
-- the value the TS engine keeps in GameState.rng, so saves are interchangeable.

local Rng = {}

local TWO32 = 4294967296
local TWO31 = 2147483648

-- JS ToInt32: truncate toward zero, wrap modulo 2^32, reinterpret as signed.
function Rng.toInt32(x: number): number
	if x ~= x or x == math.huge or x == -math.huge then
		return 0
	end
	local n = if x < 0 then math.ceil(x) else math.floor(x)
	n = n % TWO32 -- Luau % is floored, so result is in [0, 2^32)
	if n >= TWO31 then
		n -= TWO32
	end
	return n
end

local function toU32(x: number): number
	return x % TWO32
end

-- Math.imul on two unsigned 32-bit values, returned unsigned.
function Rng.imul(a: number, b: number): number
	a = toU32(a)
	b = toU32(b)
	local al = a % 65536
	local ah = (a - al) / 65536
	local bl = b % 65536
	local bh = (b - bl) / 65536
	local mid = (ah * bl + al * bh) % 65536
	return (al * bl + mid * 65536) % TWO32
end

local imul = Rng.imul
local bxor, bor, rshift = bit32.bxor, bit32.bor, bit32.rshift

-- mulberry32: small seeded PRNG. State lives in GameState so saves replay deterministically.
function Rng.nextRandom(state: { rng: number }): number
	state.rng = Rng.toInt32(state.rng + 0x6d2b79f5)
	local t = toU32(state.rng)
	t = imul(bxor(t, rshift(t, 15)), bor(t, 1))
	t = bxor(t, toU32(t + imul(bxor(t, rshift(t, 7)), bor(t, 61))))
	return bxor(t, rshift(t, 14)) / TWO32
end

function Rng.randomInt(state: { rng: number }, maxExclusive: number): number
	return math.floor(Rng.nextRandom(state) * maxExclusive)
end

-- Returns a shuffled copy (Fisher-Yates, same draw order as TS).
function Rng.shuffle<T>(state: { rng: number }, items: { T }): { T }
	local a = table.clone(items)
	for i = #a - 1, 1, -1 do -- i and j are 0-based positions as in TS
		local j = Rng.randomInt(state, i + 1)
		a[i + 1], a[j + 1] = a[j + 1], a[i + 1]
	end
	return a
end

return Rng
