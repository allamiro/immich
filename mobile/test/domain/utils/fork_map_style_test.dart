import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/utils/fork_map_style.dart';

const _serverEndpoint = 'https://photos.example.com:8443/api';
const _origin = 'https://photos.example.com:8443';

const _countries = {
  'type': 'FeatureCollection',
  'features': [
    {
      'type': 'Feature',
      'properties': {'name': 'France'},
      'geometry': {
        'type': 'Point',
        'coordinates': [2.35, 48.85],
      },
    },
  ],
};

Map<String, dynamic> _style({Map<String, dynamic>? metadata, String? glyphs, String? sprite}) => {
  'version': 8,
  'metadata': ?metadata,
  'glyphs': ?glyphs,
  'sprite': ?sprite,
  'sources': {
    'builtin-countries': {'type': 'geojson', 'data': '/fork/map/countries.json'},
    'elsewhere': {'type': 'geojson', 'data': 'https://tiles.example.org/data.json'},
    'tiles': {'type': 'vector', 'url': 'https://tiles.example.org/tiles.json'},
  },
  'layers': [
    {
      'id': 'water',
      'type': 'background',
      'paint': {'background-color': '#d3dcef'},
    },
    {'id': 'land', 'type': 'fill', 'source': 'builtin-countries'},
    {
      'id': 'country-labels',
      'type': 'symbol',
      'source': 'builtin-countries',
      'layout': {
        'text-field': ['get', 'name'],
        'text-font': ['GoogleSans', 'sans-serif'],
      },
    },
  ],
};

const _nativeHints = {
  nativeHintsKey: {
    'glyphs': '/fork/map/glyphs/{fontstack}/{range}.pbf',
    'text-font': ['Noto Sans Regular'],
  },
};

class _Server {
  final Map<String, Object?> files;
  final List<Uri> requests = [];

  _Server(this.files);

  Future<String> read(Uri uri) async {
    requests.add(uri);
    final path = uri.toString().replaceFirst(_origin, '');
    if (!uri.toString().startsWith(_origin) || !files.containsKey(path)) {
      throw StateError('Nothing is served at $uri');
    }
    return jsonEncode(files[path]);
  }
}

Future<Map<String, dynamic>> _load(_Server server) async =>
    jsonDecode(
          await loadServerMapStyle(style: '/fork/map/light.json', serverEndpoint: _serverEndpoint, read: server.read),
        )
        as Map<String, dynamic>;

List<String> _layerIds(Map<String, dynamic> style) =>
    (style['layers'] as List).map((layer) => (layer as Map<String, dynamic>)['id'] as String).toList();

void main() {
  group('isServedByServer', () {
    test('is true for a path on the server', () {
      expect(isServedByServer('/fork/map/light.json'), isTrue);
    });

    test('is false for a style on another host', () {
      expect(isServedByServer('https://tiles.immich.cloud/v1/style/light.json'), isFalse);
      expect(isServedByServer('//tiles.example.org/style.json'), isFalse);
      expect(isServedByServer('assets/style.json'), isFalse);
      expect(isServedByServer(''), isFalse);
    });
  });

  group('onServer', () {
    test('drops the api path of the endpoint and keeps the port', () {
      expect(onServer(_serverEndpoint, '/fork/map/light.json'), '$_origin/fork/map/light.json');
    });

    test('keeps the glyph placeholders readable for the map', () {
      expect(
        onServer('http://10.0.2.2:2283/api', '/fork/map/glyphs/{fontstack}/{range}.pbf'),
        'http://10.0.2.2:2283/fork/map/glyphs/{fontstack}/{range}.pbf',
      );
    });
  });

  group('loadServerMapStyle', () {
    test('reads the style and its data from the connected server only', () async {
      final server = _Server({'/fork/map/light.json': _style(), '/fork/map/countries.json': _countries});

      await _load(server);

      expect(server.requests.map((uri) => uri.toString()), [
        '$_origin/fork/map/light.json',
        '$_origin/fork/map/countries.json',
      ]);
    });

    test('puts the data of server sources into the style and leaves other sources alone', () async {
      final server = _Server({'/fork/map/light.json': _style(), '/fork/map/countries.json': _countries});

      final sources = (await _load(server))['sources'] as Map<String, dynamic>;

      expect((sources['builtin-countries'] as Map<String, dynamic>)['data'], _countries);
      expect((sources['elsewhere'] as Map<String, dynamic>)['data'], 'https://tiles.example.org/data.json');
      expect((sources['tiles'] as Map<String, dynamic>)['url'], 'https://tiles.example.org/tiles.json');
    });

    test('draws names with the glyphs and font the style offers to native apps', () async {
      final server = _Server({
        '/fork/map/light.json': _style(metadata: _nativeHints),
        '/fork/map/countries.json': _countries,
      });

      final style = await _load(server);
      final labels = (style['layers'] as List).last as Map<String, dynamic>;

      expect(style['glyphs'], '$_origin/fork/map/glyphs/{fontstack}/{range}.pbf');
      expect((labels['layout'] as Map<String, dynamic>)['text-font'], ['Noto Sans Regular']);
      expect(_layerIds(style), ['water', 'land', 'country-labels']);
    });

    test('leaves out names when the style has no glyphs, so the rest still draws', () async {
      final server = _Server({'/fork/map/light.json': _style(), '/fork/map/countries.json': _countries});

      final style = await _load(server);

      expect(style.containsKey('glyphs'), isFalse);
      expect(_layerIds(style), ['water', 'land']);
    });

    test('keeps glyphs and sprites that are already on another host', () async {
      final server = _Server({
        '/fork/map/light.json': _style(
          glyphs: 'https://fonts.example.org/{fontstack}/{range}.pbf',
          sprite: '/fork/map/sprite',
        ),
        '/fork/map/countries.json': _countries,
      });

      final style = await _load(server);

      expect(style['glyphs'], 'https://fonts.example.org/{fontstack}/{range}.pbf');
      expect(style['sprite'], '$_origin/fork/map/sprite');
      expect(_layerIds(style), ['water', 'land', 'country-labels']);
    });

    test('fails when the server does not serve the style', () async {
      final server = _Server({});

      await expectLater(_load(server), throwsStateError);
    });

    test('fails when a data file of the style is missing', () async {
      final server = _Server({'/fork/map/light.json': _style()});

      await expectLater(_load(server), throwsStateError);
    });

    test('fails when the style is not a JSON object', () async {
      final server = _Server({'/fork/map/light.json': <Object?>[]});

      await expectLater(_load(server), throwsFormatException);
    });
  });

  group('readingEachFileOnce', () {
    test('asks the server once for a file that the light and the dark style share', () async {
      final requests = <Uri>[];
      final read = readingEachFileOnce((uri) async {
        requests.add(uri);
        return 'content of ${uri.path}';
      });
      final countries = Uri.parse('https://photos.example.com/fork/map/countries.json');
      final places = Uri.parse('https://photos.example.com/fork/map/places.json');

      final contents = await Future.wait([read(countries), read(countries), read(places)]);

      expect(contents, [
        'content of /fork/map/countries.json',
        'content of /fork/map/countries.json',
        'content of /fork/map/places.json',
      ]);
      expect(requests, [countries, places]);
    });

    test('reads a file again after a read of it failed', () async {
      var isReachable = false;
      final requests = <Uri>[];
      final read = readingEachFileOnce((uri) async {
        requests.add(uri);
        if (!isReachable) {
          throw StateError('offline');
        }
        return 'content of ${uri.path}';
      });
      final countries = Uri.parse('https://photos.example.com/fork/map/countries.json');

      await expectLater(read(countries), throwsStateError);
      isReachable = true;

      expect(await read(countries), 'content of /fork/map/countries.json');
      expect(await read(countries), 'content of /fork/map/countries.json');
      expect(requests, [countries, countries]);
    });

    test('reads a file again after the reader failed before it started', () async {
      var isReachable = false;
      final read = readingEachFileOnce((uri) {
        if (!isReachable) {
          throw StateError('offline');
        }
        return Future.value('content of ${uri.path}');
      });
      final countries = Uri.parse('https://photos.example.com/fork/map/countries.json');

      await expectLater(read(countries), throwsStateError);
      isReachable = true;

      expect(await read(countries), 'content of /fork/map/countries.json');
    });
  });

  group('requestsOnlyFrom', () {
    const origin = 'https://photos.example.com';

    test('accepts a style whose requests all go to the server', () {
      final style = jsonEncode({
        'glyphs': '$origin/fork/map/glyphs/{fontstack}/{range}.pbf',
        'sources': {
          'countries': {'type': 'geojson', 'data': <String, Object?>{}},
        },
      });

      expect(requestsOnlyFrom(style, origin), isTrue);
    });

    test('rejects a style that asks another host for glyphs, sprites, tiles or data', () {
      for (final style in [
        {'glyphs': 'https://fonts.example.org/{fontstack}/{range}.pbf'},
        {'sprite': 'https://sprites.example.org/sprite'},
        {
          'sprite': [
            {'id': 'default', 'url': 'https://sprites.example.org/sprite'},
          ],
        },
        {
          'sources': {
            'tiles': {
              'type': 'vector',
              'tiles': ['https://tiles.example.org/{z}/{x}/{y}.pbf'],
            },
          },
        },
        {
          'sources': {
            'tiles': {'type': 'vector', 'url': 'https://tiles.example.org/tiles.json'},
          },
        },
        {
          'sources': {
            'places': {'type': 'geojson', 'data': 'https://data.example.org/places.json'},
          },
        },
        {'glyphs': 'https://photos.example.com.evil.org/{fontstack}/{range}.pbf'},
      ]) {
        expect(requestsOnlyFrom(jsonEncode(style), origin), isFalse, reason: jsonEncode(style));
      }
    });
  });
}
