--!strict
-- Minimal JSON decoder for running the engine outside Roblox (parity harness only).
-- Inside Roblox, use the Rojo-generated data modules or HttpService:JSONDecode.
-- null decodes to nil (same as Rojo's JSON modules and HttpService).

local Json = {}

local function decodeError(str: string, pos: number, msg: string): never
	error(`JSON error at byte {pos}: {msg} near '{str:sub(pos, pos + 20)}'`)
end

local escapes = { ['"'] = '"', ["\\"] = "\\", ["/"] = "/", b = "\b", f = "\f", n = "\n", r = "\r", t = "\t" }

local function skip(str: string, pos: number): number
	return (str:find("[^ \t\r\n]", pos) or #str + 1) :: number
end

local parseValue: (string, number) -> (any, number)

local function parseString(str: string, pos: number): (string, number)
	-- pos points at the opening quote
	local parts = {}
	local i = pos + 1
	while true do
		local c = str:sub(i, i)
		if c == "" then
			decodeError(str, pos, "unterminated string")
		elseif c == '"' then
			return table.concat(parts), i + 1
		elseif c == "\\" then
			local e = str:sub(i + 1, i + 1)
			if e == "u" then
				local cp = tonumber(str:sub(i + 2, i + 5), 16)
				if not cp then
					decodeError(str, i, "bad \\u escape")
				end
				local code = cp :: number
				i += 6
				if code >= 0xD800 and code <= 0xDBFF and str:sub(i, i + 1) == "\\u" then
					local lo = tonumber(str:sub(i + 2, i + 5), 16)
					if lo and lo >= 0xDC00 and lo <= 0xDFFF then
						code = 0x10000 + (code - 0xD800) * 0x400 + (lo - 0xDC00)
						i += 6
					end
				end
				table.insert(parts, utf8.char(code))
			else
				local r = escapes[e]
				if not r then
					decodeError(str, i, "bad escape")
				end
				table.insert(parts, r)
				i += 2
			end
		else
			local j = (str:find('[\\"]', i) or #str + 1) :: number
			table.insert(parts, str:sub(i, j - 1))
			i = j
		end
	end
end

parseValue = function(str: string, pos: number): (any, number)
	pos = skip(str, pos)
	local c = str:sub(pos, pos)
	if c == "{" then
		local obj = {}
		pos = skip(str, pos + 1)
		if str:sub(pos, pos) == "}" then
			return obj, pos + 1
		end
		while true do
			pos = skip(str, pos)
			if str:sub(pos, pos) ~= '"' then
				decodeError(str, pos, "expected key")
			end
			local key, value
			key, pos = parseString(str, pos)
			pos = skip(str, pos)
			if str:sub(pos, pos) ~= ":" then
				decodeError(str, pos, "expected ':'")
			end
			value, pos = parseValue(str, pos + 1)
			obj[key] = value
			pos = skip(str, pos)
			local d = str:sub(pos, pos)
			if d == "}" then
				return obj, pos + 1
			elseif d ~= "," then
				decodeError(str, pos, "expected ',' or '}'")
			end
			pos += 1
		end
	elseif c == "[" then
		local arr = {}
		local n = 0
		pos = skip(str, pos + 1)
		if str:sub(pos, pos) == "]" then
			return arr, pos + 1
		end
		while true do
			local value
			value, pos = parseValue(str, pos)
			n += 1
			arr[n] = value
			pos = skip(str, pos)
			local d = str:sub(pos, pos)
			if d == "]" then
				return arr, pos + 1
			elseif d ~= "," then
				decodeError(str, pos, "expected ',' or ']'")
			end
			pos += 1
		end
	elseif c == '"' then
		return parseString(str, pos)
	elseif str:sub(pos, pos + 3) == "true" then
		return true, pos + 4
	elseif str:sub(pos, pos + 4) == "false" then
		return false, pos + 5
	elseif str:sub(pos, pos + 3) == "null" then
		return nil, pos + 4
	else
		local s, e = str:find("^-?%d+%.?%d*[eE]?[-+]?%d*", pos)
		if not s then
			decodeError(str, pos, "unexpected character")
		end
		local num = tonumber(str:sub(s :: number, e :: number))
		if num == nil then
			decodeError(str, pos, "bad number")
		end
		return num, (e :: number) + 1
	end
end

function Json.decode(str: string): any
	local value, pos = parseValue(str, 1)
	pos = skip(str, pos)
	if pos <= #str then
		decodeError(str, pos, "trailing characters")
	end
	return value
end

return Json
