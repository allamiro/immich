import 'dart:convert';

typedef ServerFileReader = Future<String> Function(Uri uri);

ServerFileReader readingEachFileOnce(ServerFileReader read) {
  final pending = <Uri, Future<String>>{};

  Future<String> readForgettingFailure(Uri uri) async {
    try {
      return await Future.sync(() => read(uri));
    } catch (_) {
      pending.removeWhere((cached, _) => cached == uri);
      rethrow;
    }
  }

  return (uri) => pending.putIfAbsent(uri, () => readForgettingFailure(uri));
}

const nativeHintsKey = 'fork:native';

bool isServedByServer(String reference) => reference.startsWith('/') && !reference.startsWith('//');

String onServer(String serverEndpoint, String path) => '${Uri.parse(serverEndpoint).origin}$path';

Future<String> loadServerMapStyle({
  required String style,
  required String serverEndpoint,
  required ServerFileReader read,
}) async {
  String absolute(String reference) => isServedByServer(reference) ? onServer(serverEndpoint, reference) : reference;
  Future<Object?> readJson(String path) async => jsonDecode(await read(Uri.parse(onServer(serverEndpoint, path))));

  final document = await readJson(style);
  if (document is! Map<String, dynamic>) {
    throw FormatException('The map style at $style is not a JSON object');
  }

  await _inlineServerSources(document, readJson);
  _applyNativeHints(document);
  _makeAbsolute(document, 'glyphs', absolute);
  _makeAbsolute(document, 'sprite', absolute);
  _dropTextLayersWithoutGlyphs(document);

  return jsonEncode(document);
}

Future<void> _inlineServerSources(Map<String, dynamic> document, Future<Object?> Function(String path) readJson) async {
  final sources = document['sources'];
  if (sources is! Map<String, dynamic>) {
    return;
  }

  await Future.wait(
    sources.values.whereType<Map<String, dynamic>>().map((source) async {
      final data = source['data'];
      if (data is String && isServedByServer(data)) {
        source['data'] = await readJson(data);
      }
    }),
  );
}

void _applyNativeHints(Map<String, dynamic> document) {
  final metadata = document['metadata'];
  final hints = metadata is Map<String, dynamic> ? metadata[nativeHintsKey] : null;
  if (hints is! Map<String, dynamic>) {
    return;
  }

  final glyphs = hints['glyphs'];
  if (glyphs is String) {
    document['glyphs'] = glyphs;
  }

  final textFont = hints['text-font'];
  if (textFont is List) {
    for (final layout in _layersOf(document).map((layer) => layer['layout']).whereType<Map<String, dynamic>>()) {
      if (layout.containsKey('text-field')) {
        layout['text-font'] = textFont;
      }
    }
  }
}

void _makeAbsolute(Map<String, dynamic> document, String key, String Function(String reference) absolute) {
  final value = document[key];
  if (value is String) {
    document[key] = absolute(value);
  }
}

void _dropTextLayersWithoutGlyphs(Map<String, dynamic> document) {
  final layers = document['layers'];
  if (document['glyphs'] is String || layers is! List) {
    return;
  }

  layers.removeWhere((layer) => layer is Map<String, dynamic> && _drawsText(layer));
}

bool _drawsText(Map<String, dynamic> layer) {
  final layout = layer['layout'];
  return layer['type'] == 'symbol' && layout is Map<String, dynamic> && layout.containsKey('text-field');
}

Iterable<Map<String, dynamic>> _layersOf(Map<String, dynamic> document) {
  final layers = document['layers'];
  return layers is List ? layers.whereType<Map<String, dynamic>>() : const [];
}

bool requestsOnlyFrom(String style, String origin) {
  final document = jsonDecode(style);
  if (document is! Map<String, dynamic>) {
    return false;
  }

  bool isOnOrigin(Object? reference) => reference is! String || reference.startsWith('$origin/');
  return [
    document['glyphs'],
    ..._spriteReferences(document['sprite']),
    ..._sourceReferences(document['sources']),
  ].every(isOnOrigin);
}

Iterable<Object?> _spriteReferences(Object? sprite) =>
    sprite is List ? sprite.whereType<Map<String, dynamic>>().map((entry) => entry['url']) : [sprite];

Iterable<Object?> _sourceReferences(Object? sources) => sources is Map<String, dynamic>
    ? sources.values.whereType<Map<String, dynamic>>().expand(
        (source) => [source['url'], source['data'], ...(source['tiles'] is List ? source['tiles'] as List : const [])],
      )
    : const [];
