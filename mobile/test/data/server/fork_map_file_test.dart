import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:immich_mobile/data/server/fork_map_file.dart';

final _countries = Uri.parse('https://photos.example.com/fork/map/countries.json');

void main() {
  test('reads a file of the server as UTF-8 text', () async {
    final requests = <Uri>[];
    final client = MockClient((request) async {
      requests.add(request.url);
      return http.Response.bytes(utf8.encode('{"name":"Côte d’Ivoire"}'), HttpStatus.ok);
    });

    final content = await ForkMapFileApiRepository(() => client).read(_countries);

    expect(content, '{"name":"Côte d’Ivoire"}');
    expect(requests, [_countries]);
  });

  test('fails when the server does not answer with the file', () async {
    final client = MockClient((_) async => http.Response('Not Found', HttpStatus.notFound));

    await expectLater(
      ForkMapFileApiRepository(() => client).read(_countries),
      throwsA(isA<HttpException>().having((error) => error.uri, 'uri', _countries)),
    );
  });

  test('uses the client that is current when the file is read', () async {
    var client = MockClient((_) async => http.Response('first', HttpStatus.ok));
    final repository = ForkMapFileApiRepository(() => client);

    expect(await repository.read(_countries), 'first');

    client = MockClient((_) async => http.Response('second', HttpStatus.ok));

    expect(await repository.read(_countries), 'second');
  });
}
