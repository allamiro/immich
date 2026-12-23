import '../../../app.css';

const mapCredit = () => {
  const map = document.createElement('div');
  map.className = 'dark text-white';
  const credit = document.createElement('div');
  credit.className = 'maplibregl-ctrl maplibregl-ctrl-attrib';
  map.append(credit);
  document.body.append(map);
  return { credit, map };
};

test('keeps the map credit dark on its light box in the dark theme', () => {
  const { credit, map } = mapCredit();

  expect(getComputedStyle(map).color).toBe('rgb(255, 255, 255)');
  expect(getComputedStyle(credit).color).toBe('rgb(0, 0, 0)');

  map.remove();
});
