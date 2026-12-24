import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart';
import 'package:http/testing.dart';
import 'package:immich_mobile/infrastructure/repositories/network.repository.dart';
import 'package:immich_mobile/services/api.service.dart';

void main() {
  List<Request> redirect(String from, String to) {
    final requests = <Request>[];
    NetworkRepository.client = MockClient((request) async {
      requests.add(request);
      final address = request.url.toString();
      if (address.startsWith(from)) {
        return Response('', 308, headers: {'location': address.replaceFirst(from, to)}, isRedirect: true);
      }
      return switch (request.url.path) {
        '/.well-known/immich' => Response('{"api":{"endpoint":"/api"}}', 200),
        '/api/server/ping' => Response('{"res":"pong"}', 200),
        _ => Response('', 404),
      };
    });
    return requests;
  }

  group('resolveEndpoint', () {
    test('Should use https when the server redirects http to https', () async {
      redirect('http://immich.test', 'https://immich.test');

      expect(await ApiService().resolveEndpoint('http://immich.test'), 'https://immich.test/api');
    });

    test('Should throw before sending anything to another server the address redirects to', () async {
      final requests = redirect('http://immich.test', 'https://other.test');

      await expectLater(
        ApiService().resolveEndpoint('http://immich.test'),
        throwsA(isA<ServerRedirectException>().having((e) => e.to.origin, 'to', 'https://other.test')),
      );
      expect(requests.single.followRedirects, isFalse);
    });

    test('Should follow a redirect to another path of the same server', () async {
      final requests = <Uri>[];
      NetworkRepository.client = MockClient((request) async {
        requests.add(request.url);
        return switch (request.url.path) {
          '/.well-known/immich' => Response('', 301, headers: {'location': '/.well-known/immich/'}, isRedirect: true),
          '/.well-known/immich/' => Response('{"api":{"endpoint":"/photos/api"}}', 200),
          '/photos/api/server/ping' => Response('{"res":"pong"}', 200),
          _ => Response('', 404),
        };
      });

      expect(await ApiService().resolveEndpoint('https://immich.test'), 'https://immich.test/photos/api');
      expect(requests.map((url) => url.origin).toSet(), {'https://immich.test'});
    });

    for (final (page, location) in [('login page', '/login'), ('redirect loop', '/.well-known/immich')]) {
      test('Should use the entered address when the lookup ends in a $page', () async {
        NetworkRepository.client = MockClient(
          (request) async => switch (request.url.path) {
            '/.well-known/immich' => Response('', 302, headers: {'location': location}, isRedirect: true),
            '/login' => Response('<html></html>', 200),
            '/api/server/ping' => Response('{"res":"pong"}', 200),
            _ => Response('', 404),
          },
        );

        expect(await ApiService().resolveEndpoint('https://immich.test'), 'https://immich.test');
      });
    }
  });
}
