import 'package:dio/dio.dart';

/// True when a request failed because the server could not be reached at all
/// (no connection, DNS failure, timeout) rather than because the server
/// answered with an error. Only these failures justify queueing a sale
/// offline: a real rejection (out of stock, bad request, ...) must be shown to
/// the cashier, not silently retried later.
bool isNetworkError(Object error) {
  if (error is! DioException) return false;
  if (error.response != null) return false;
  return error.type != DioExceptionType.cancel &&
      error.type != DioExceptionType.badCertificate;
}

/// HTTP status code of a failed request, or null if there was no response.
int? statusCodeOf(Object error) =>
    error is DioException ? error.response?.statusCode : null;

/// A short human-readable message for a failed request. Prefers the ERP's
/// `{"success": false, "error": {"code": "...", "message": "..."}}` body and
/// still understands a plain `{"error": "..."}` or `{"message": "..."}`.
String errorMessage(Object error) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map) {
      final err = data['error'];
      if (err is String && err.isNotEmpty) return err;
      if (err is Map && err['message'] is String) {
        return err['message'] as String;
      }
      if (data['message'] is String) return data['message'] as String;
    }
    if (isNetworkError(error)) return 'Cannot reach the server';
    final status = error.response?.statusCode;
    if (status != null) return 'Server error ($status)';
    return error.message ?? 'Request failed';
  }
  return error.toString();
}
