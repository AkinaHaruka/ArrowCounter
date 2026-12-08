/**
 * 轻量无依赖 ISO/IEC 18004 QR Code (Version 1-6, ECC Level M, Byte Mode)
 * 生成模块矩阵并渲染至微信小程序 Canvas 2D。
 * 最大容量 106 字节，完全满足代记二维码载荷（约 43 字节）的毫秒级离线绘制。
 */

interface VersionSpec {
  version: number;
  size: number;
  maxBytes: number;
  totalDataCodewords: number;
  blocks: number;
  dataPerBlock: number;
  eccPerBlock: number;
  alignCenter: number | null;
}

const VERSION_SPECS_M: VersionSpec[] = [
  { version: 1, size: 21, maxBytes: 14, totalDataCodewords: 16, blocks: 1, dataPerBlock: 16, eccPerBlock: 10, alignCenter: null },
  { version: 2, size: 25, maxBytes: 26, totalDataCodewords: 28, blocks: 1, dataPerBlock: 28, eccPerBlock: 16, alignCenter: 18 },
  { version: 3, size: 29, maxBytes: 42, totalDataCodewords: 44, blocks: 1, dataPerBlock: 44, eccPerBlock: 26, alignCenter: 22 },
  { version: 4, size: 33, maxBytes: 62, totalDataCodewords: 64, blocks: 2, dataPerBlock: 32, eccPerBlock: 18, alignCenter: 26 },
  { version: 5, size: 37, maxBytes: 84, totalDataCodewords: 86, blocks: 2, dataPerBlock: 43, eccPerBlock: 24, alignCenter: 30 },
  { version: 6, size: 41, maxBytes: 106, totalDataCodewords: 108, blocks: 4, dataPerBlock: 27, eccPerBlock: 16, alignCenter: 34 },
];

// GF(256) exp/log tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: number[], eccCount: number): number[] {
  const gen = rsGeneratorPoly(eccCount);
  const res = new Array<number>(eccCount).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let j = 0; j < eccCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function utf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

function computeFormatBits(mask: number): number {
  // ECC Level M = 00 (2 bits), mask = 3 bits
  const data = (0b00 << 3) | (mask & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function encodeCodewords(bytes: number[], spec: VersionSpec): number[] {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit character count (Versions 1..9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxDataBits = spec.totalDataCodewords * 8;
  const termLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) {
      val = (val << 1) | bits[i + j];
    }
    dataCodewords.push(val);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.totalDataCodewords) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into RS blocks & interleave
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const start = b * spec.dataPerBlock;
    const block = dataCodewords.slice(start, start + spec.dataPerBlock);
    dataBlocks.push(block);
    eccBlocks.push(rsComputeEcc(block, spec.eccPerBlock));
  }

  const finalCodewords: number[] = [];
  for (let i = 0; i < spec.dataPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      finalCodewords.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      finalCodewords.push(eccBlocks[b][i]);
    }
  }
  return finalCodewords;
}

function buildMatrixForMask(codewords: number[], spec: VersionSpec, mask: number): boolean[][] {
  const size = spec.size;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment pattern (Versions 2..6 have single center at [alignCenter, alignCenter])
  if (spec.alignCenter !== null) {
    const center = spec.alignCenter;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(center + dr, center + dc, dist !== 1);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunc(size - 8, 8, true);

  // Reserve & draw format information
  const fmt = computeFormatBits(mask);
  const fmtBit = (i: number) => ((fmt >> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) setFunc(8, i, fmtBit(14 - i));
  setFunc(8, 7, fmtBit(8));
  setFunc(8, 8, fmtBit(7));
  setFunc(7, 8, fmtBit(6));
  for (let i = 0; i <= 5; i++) setFunc(5 - i, 8, fmtBit(5 - i));

  for (let i = 0; i <= 6; i++) setFunc(size - 1 - i, 8, fmtBit(14 - i));
  for (let i = 0; i <= 7; i++) setFunc(8, size - 8 + i, fmtBit(7 - i));

  // Place data bits in upward/downward 2-column zig-zag
  const bitStream: number[] = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) {
      bitStream.push((cw >> i) & 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          const rawBit = bitIdx < bitStream.length ? bitStream[bitIdx++] === 1 : false;
          modules[r][c] = maskCondition(mask, r, c) ? !rawBit : rawBit;
        }
      }
    }
    upward = !upward;
  }

  return modules;
}

function evaluatePenalty(m: boolean[][]): number {
  const n = m.length;
  let penalty = 0;

  // Rule 1: adjacent modules in row/col of same color
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === m[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === m[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const color = m[r][c];
      if (color === m[r][c + 1] && color === m[r + 1][c] && color === m[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark module ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r][c]) darkCount++;
    }
  }
  const ratioDiff = Math.abs((darkCount * 100) / (n * n) - 50);
  penalty += Math.floor(ratioDiff / 5) * 10;

  return penalty;
}

/**
 * 生成二维码布尔矩阵（true 表示深色模块）
 */
export function generateQRMatrix(text: string): boolean[][] {
  const bytes = utf8Bytes(text);
  const spec = VERSION_SPECS_M.find((s) => bytes.length <= s.maxBytes);
  if (!spec) {
    throw new Error(`QR payload exceeds supported length (${bytes.length} bytes)`);
  }
  const codewords = encodeCodewords(bytes, spec);

  let bestMatrix: boolean[][] | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = buildMatrixForMask(codewords, spec, mask);
    const score = evaluatePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }
  return bestMatrix!;
}

/**
 * 将二维码绘制到微信小程序 Canvas 2D 节点上
 */
export function drawQRToCanvas(
  componentOrPage: WechatMiniprogram.Component.TrivialInstance | WechatMiniprogram.Page.TrivialInstance,
  canvasSelector: string,
  text: string,
  displaySizePx = 220
): Promise<void> {
  return new Promise((resolve, reject) => {
    const matrix = generateQRMatrix(text);
    const quietZone = 4;
    const totalModules = matrix.length + quietZone * 2;

    const query = componentOrPage.createSelectorQuery();
    query
      .select(canvasSelector)
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) {
          reject(new Error('未找到二维码 Canvas 节点'));
          return;
        }
        const canvas = res[0].node as WechatMiniprogram.Canvas;
        const ctx = canvas.getContext('2d');
        const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
        const targetSize = res[0].width || displaySizePx;

        canvas.width = Math.round(targetSize * dpr);
        canvas.height = Math.round(targetSize * dpr);
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetSize, targetSize);

        const cellSize = targetSize / totalModules;
        ctx.fillStyle = '#111827';

        for (let r = 0; r < matrix.length; r++) {
          for (let c = 0; c < matrix.length; c++) {
            if (matrix[r][c]) {
              const x = Math.floor((c + quietZone) * cellSize);
              const y = Math.floor((r + quietZone) * cellSize);
              const w = Math.ceil((c + quietZone + 1) * cellSize) - x;
              const h = Math.ceil((r + quietZone + 1) * cellSize) - y;
              ctx.fillRect(x, y, w, h);
            }
          }
        }
        resolve();
      });
  });
}
