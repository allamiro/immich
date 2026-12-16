import 'dart:convert';
import 'dart:io';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:immich_mobile/infrastructure/repositories/network.repository.dart';

final forkMapFileApiRepositoryProvider = Provider((_) => const ForkMapFileApiRepository(_sharedClient));

http.Client _sharedClient() => NetworkRepository.client;

class ForkMapFileApiRepository {
  final http.Client Function() _client;

  const ForkMapFileApiRepository(this._client);

  Future<String> read(Uri uri) async {
    final response = await _client().get(uri);
    if (response.statusCode != HttpStatus.ok) {
      throw HttpException('The server answered ${response.statusCode}', uri: uri);
    }

    return utf8.decode(response.bodyBytes);
  }
}
