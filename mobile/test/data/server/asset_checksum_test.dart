import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:immich_mobile/data/server/asset_checksum.dart';
import 'package:openapi/api.dart';

void main() {
  test('getStoredChecksums returns only checksums the server holds outside the trash', () async {
    late Map<String, dynamic> requestBody;
    final apiClient = ApiClient(basePath: 'https://photos.example.test/api')
      ..client = MockClient((request) async {
        requestBody = jsonDecode(request.body) as Map<String, dynamic>;
        return http.Response(
          jsonEncode({
            'results': [
              {
                'id': 'stored',
                'action': 'reject',
                'reason': 'duplicate',
                'assetId': '7a3c7f43-58a4-4b8e-9b55-2b0e6f6d2b11',
                'isTrashed': false,
              },
              {
                'id': 'trashed',
                'action': 'reject',
                'reason': 'duplicate',
                'assetId': '8b4d8f54-69b5-4c9f-8c66-3c1f7a7e3c22',
                'isTrashed': true,
              },
              {'id': 'missing', 'action': 'accept'},
              {'id': 'unsupported', 'action': 'reject', 'reason': 'unsupported-format'},
            ],
          }),
          200,
        );
      });
    final sut = AssetChecksumApiRepository(AssetsApi(apiClient));

    final result = await sut.getStoredChecksums(['stored', 'trashed', 'missing', 'unsupported']);

    expect(result, {'stored'});
    expect(requestBody, {
      'assets': [
        {'checksum': 'stored', 'id': 'stored'},
        {'checksum': 'trashed', 'id': 'trashed'},
        {'checksum': 'missing', 'id': 'missing'},
        {'checksum': 'unsupported', 'id': 'unsupported'},
      ],
    });
  });
}
