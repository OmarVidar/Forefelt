const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const root = path.resolve(__dirname, '..');
const sourcePath = path.join(root, 'assets/brand/forefelt-mark.png');
const outputPaths = [
  path.join(root, 'assets/brand/forefelt-mark-left.png'),
  path.join(root, 'assets/brand/forefelt-mark-right.png'),
];

const source = PNG.sync.read(fs.readFileSync(sourcePath));
const pixelCount = source.width * source.height;
const labels = new Int8Array(pixelCount).fill(-1);
const components = [];

const hasVisibleAlpha = (index) => source.data[index * 4 + 3] > 1;

for (let index = 0; index < pixelCount; index += 1) {
  if (labels[index] !== -1 || !hasVisibleAlpha(index)) continue;

  const componentIndex = components.length;
  const component = { indexes: [], xTotal: 0 };
  const pending = [index];
  labels[index] = componentIndex;

  while (pending.length > 0) {
    const current = pending.pop();
    const x = current % source.width;
    const y = Math.floor(current / source.width);
    component.indexes.push(current);
    component.xTotal += x;

    for (let yOffset = -1; yOffset <= 1; yOffset += 1) {
      for (let xOffset = -1; xOffset <= 1; xOffset += 1) {
        if (xOffset === 0 && yOffset === 0) continue;
        const nextX = x + xOffset;
        const nextY = y + yOffset;
        if (nextX < 0 || nextY < 0 || nextX >= source.width || nextY >= source.height) continue;
        const next = nextY * source.width + nextX;
        if (labels[next] === -1 && hasVisibleAlpha(next)) {
          labels[next] = componentIndex;
          pending.push(next);
        }
      }
    }
  }

  components.push(component);
}

const pieces = components
  .filter((component) => component.indexes.length > 1000)
  .sort((first, second) =>
    first.xTotal / first.indexes.length - second.xTotal / second.indexes.length,
  );

if (pieces.length !== 2) {
  throw new Error(`Expected two logo pieces, found ${pieces.length}.`);
}

pieces.forEach((piece, pieceIndex) => {
  const output = new PNG({ width: source.width, height: source.height });
  for (const index of piece.indexes) {
    const offset = index * 4;
    output.data[offset] = source.data[offset];
    output.data[offset + 1] = source.data[offset + 1];
    output.data[offset + 2] = source.data[offset + 2];
    output.data[offset + 3] = source.data[offset + 3];
  }
  fs.writeFileSync(outputPaths[pieceIndex], PNG.sync.write(output));
});

console.log('Extracted the two canonical Forefelt mark pieces.');
