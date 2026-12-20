import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';

// ── Models ────────────────────────────────────────────────────────────────────

class HrStats {
  final int totalEmployees;
  final int activeJobPostings;
  final int pendingLeaveRequests;
  final int upcomingEvaluations;

  const HrStats({
    this.totalEmployees = 0,
    this.activeJobPostings = 0,
    this.pendingLeaveRequests = 0,
    this.upcomingEvaluations = 0,
  });

  factory HrStats.fromJson(Map<String, dynamic> json) => HrStats(
        totalEmployees: (json['totalEmployees'] as num?)?.toInt() ?? 0,
        activeJobPostings: (json['activeJobPostings'] as num?)?.toInt() ?? 0,
        pendingLeaveRequests:
            (json['pendingLeaveRequests'] as num?)?.toInt() ?? 0,
        upcomingEvaluations:
            (json['upcomingEvaluations'] as num?)?.toInt() ?? 0,
      );
}

class JobPosting {
  final String id;
  final String title;
  final String department;
  final String status;
  final String? location;
  final String? type;
  final int applicantCount;

  const JobPosting({
    required this.id,
    required this.title,
    required this.department,
    required this.status,
    this.location,
    this.type,
    this.applicantCount = 0,
  });

  factory JobPosting.fromJson(Map<String, dynamic> json) {
    final count = json['_count'];
    return JobPosting(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      department: json['department']?.toString() ?? '',
      status: json['status']?.toString() ?? 'DRAFT',
      location: json['location']?.toString(),
      type: json['type']?.toString(),
      applicantCount: count is Map
          ? ((count['applicants'] as num?)?.toInt() ?? 0)
          : 0,
    );
  }
}

class PerformanceGoal {
  final String id;
  final String title;
  final String status;
  final double progress;
  final String? targetDate;

  const PerformanceGoal({
    required this.id,
    required this.title,
    required this.status,
    this.progress = 0,
    this.targetDate,
  });

  factory PerformanceGoal.fromJson(Map<String, dynamic> json) =>
      PerformanceGoal(
        id: json['id']?.toString() ?? '',
        title: json['title']?.toString() ?? '',
        status: json['status']?.toString() ?? 'IN_PROGRESS',
        progress: (json['progress'] as num?)?.toDouble() ?? 0,
        targetDate: json['targetDate']?.toString(),
      );
}

class BenefitPlan {
  final String id;
  final String name;
  final String type;
  final String provider;
  final String description;

  const BenefitPlan({
    required this.id,
    required this.name,
    required this.type,
    required this.provider,
    required this.description,
  });

  factory BenefitPlan.fromJson(Map<String, dynamic> json) => BenefitPlan(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        type: json['type']?.toString() ?? 'other',
        provider: json['provider']?.toString() ?? '',
        description: json['description']?.toString() ?? '',
      );
}

class BenefitEnrollment {
  final String benefitId;

  const BenefitEnrollment({required this.benefitId});

  factory BenefitEnrollment.fromJson(Map<String, dynamic> json) =>
      BenefitEnrollment(
        benefitId: json['benefitId']?.toString() ?? '',
      );
}

class LeaveType {
  final String id;
  final String name;

  const LeaveType({required this.id, required this.name});

  factory LeaveType.fromJson(Map<String, dynamic> json) => LeaveType(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
      );
}

class LeaveBalance {
  final String id;
  final String leaveTypeName;
  final double remaining;
  final double used;
  final double total;

  const LeaveBalance({
    required this.id,
    required this.leaveTypeName,
    this.remaining = 0,
    this.used = 0,
    this.total = 0,
  });

  factory LeaveBalance.fromJson(Map<String, dynamic> json) {
    final lt = json['leaveType'];
    final name = lt is Map
        ? (lt['name']?.toString() ?? 'Leave')
        : (json['leaveTypeName']?.toString() ?? json['name']?.toString() ?? 'Leave');
    final total = (json['totalDays'] as num?)?.toDouble() ??
        (json['total'] as num?)?.toDouble() ??
        (json['allocated'] as num?)?.toDouble() ??
        0;
    final used = (json['usedDays'] as num?)?.toDouble() ??
        (json['used'] as num?)?.toDouble() ??
        0;
    final remaining = (json['remainingDays'] as num?)?.toDouble() ??
        (json['remaining'] as num?)?.toDouble() ??
        (total - used);
    return LeaveBalance(
      id: json['id']?.toString() ?? name,
      leaveTypeName: name,
      remaining: remaining,
      used: used,
      total: total,
    );
  }
}

class LeaveRequestItem {
  final String id;
  final String employeeName;
  final String leaveTypeName;
  final String startDate;
  final String endDate;
  final double days;
  final String status;
  final String? reason;

  const LeaveRequestItem({
    required this.id,
    required this.employeeName,
    required this.leaveTypeName,
    required this.startDate,
    required this.endDate,
    this.days = 0,
    required this.status,
    this.reason,
  });

  factory LeaveRequestItem.fromJson(Map<String, dynamic> json) {
    final emp = json['employee'] ?? json['user'];
    final lt = json['leaveType'];
    return LeaveRequestItem(
      id: json['id']?.toString() ?? '',
      employeeName: emp is Map
          ? (emp['name']?.toString() ?? emp['email']?.toString() ?? 'Employee')
          : (json['employeeName']?.toString() ?? ''),
      leaveTypeName: lt is Map
          ? (lt['name']?.toString() ?? 'Leave')
          : (json['leaveTypeName']?.toString() ?? 'Leave'),
      startDate: json['startDate']?.toString() ?? '',
      endDate: json['endDate']?.toString() ?? '',
      days: (json['days'] as num?)?.toDouble() ??
          (json['totalDays'] as num?)?.toDouble() ??
          0,
      status: json['status']?.toString() ?? 'PENDING',
      reason: json['reason']?.toString(),
    );
  }
}

class AttendanceRecord {
  final String id;
  final String date;
  final String? clockIn;
  final String? clockOut;
  final double workHours;
  final String status;
  final String? notes;

  const AttendanceRecord({
    required this.id,
    required this.date,
    this.clockIn,
    this.clockOut,
    this.workHours = 0,
    required this.status,
    this.notes,
  });

  factory AttendanceRecord.fromJson(Map<String, dynamic> json) =>
      AttendanceRecord(
        id: json['id']?.toString() ?? '',
        date: json['date']?.toString() ?? '',
        clockIn: json['clockIn']?.toString(),
        clockOut: json['clockOut']?.toString(),
        workHours: (json['workHours'] as num?)?.toDouble() ?? 0,
        status: json['status']?.toString() ?? 'present',
        notes: json['notes']?.toString(),
      );
}

class AttendanceSummary {
  final int totalPresent;
  final int totalAbsent;
  final int totalLate;
  final int totalHalfDays;
  final double averageWorkHours;
  final double attendancePercentage;

  const AttendanceSummary({
    this.totalPresent = 0,
    this.totalAbsent = 0,
    this.totalLate = 0,
    this.totalHalfDays = 0,
    this.averageWorkHours = 0,
    this.attendancePercentage = 0,
  });

  factory AttendanceSummary.fromJson(Map<String, dynamic> json) =>
      AttendanceSummary(
        totalPresent: (json['totalPresent'] as num?)?.toInt() ?? 0,
        totalAbsent: (json['totalAbsent'] as num?)?.toInt() ?? 0,
        totalLate: (json['totalLate'] as num?)?.toInt() ?? 0,
        totalHalfDays: (json['totalHalfDays'] as num?)?.toInt() ?? 0,
        averageWorkHours: (json['averageWorkHours'] as num?)?.toDouble() ?? 0,
        attendancePercentage:
            (json['attendancePercentage'] as num?)?.toDouble() ?? 0,
      );
}

class AttendanceData {
  final List<AttendanceRecord> records;
  final AttendanceSummary summary;

  const AttendanceData({
    required this.records,
    required this.summary,
  });
}

class HrEmployee {
  final String id;
  final String name;
  final String email;
  final String role;
  final String? phone;
  final String? employeeCode;
  final String? branchName;
  final String? departmentName;
  final bool isActive;

  const HrEmployee({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.phone,
    this.employeeCode,
    this.branchName,
    this.departmentName,
    this.isActive = true,
  });

  factory HrEmployee.fromJson(Map<String, dynamic> json) {
    final branch = json['branch'];
    final dept = json['department'];
    return HrEmployee(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? json['email']?.toString() ?? '',
      email: json['email']?.toString() ?? '',
      role: json['role']?.toString() ?? 'user',
      phone: json['phone']?.toString(),
      employeeCode: json['employeeCode']?.toString(),
      branchName: branch is Map ? branch['name']?.toString() : null,
      departmentName: dept is Map ? dept['name']?.toString() : null,
      isActive: json['isActive'] as bool? ?? true,
    );
  }
}

// ── Providers ─────────────────────────────────────────────────────────────────

List<Map<String, dynamic>> _asList(dynamic data) {
  if (data is List) {
    return data.whereType<Map<String, dynamic>>().toList();
  }
  return const [];
}

final hrStatsProvider = FutureProvider.autoDispose<HrStats>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/stats');
  final data = res.data;
  if (data is Map<String, dynamic>) return HrStats.fromJson(data);
  return const HrStats();
});

final jobPostingsProvider =
    FutureProvider.autoDispose<List<JobPosting>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/recruitment/postings');
  return _asList(res.data).map(JobPosting.fromJson).toList();
});

final performanceGoalsProvider =
    FutureProvider.autoDispose<List<PerformanceGoal>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/performance/goals');
  return _asList(res.data).map(PerformanceGoal.fromJson).toList();
});

final benefitPlansProvider =
    FutureProvider.autoDispose<List<BenefitPlan>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/benefits');
  return _asList(res.data).map(BenefitPlan.fromJson).toList();
});

final myEnrollmentsProvider =
    FutureProvider.autoDispose<List<BenefitEnrollment>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/benefits/my-enrollments');
  return _asList(res.data).map(BenefitEnrollment.fromJson).toList();
});

final leaveTypesProvider =
    FutureProvider.autoDispose<List<LeaveType>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/leaves/types');
  return _asList(res.data).map(LeaveType.fromJson).toList();
});

final leaveBalanceProvider =
    FutureProvider.autoDispose<List<LeaveBalance>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/leaves/my-balance');
  return _asList(res.data).map(LeaveBalance.fromJson).toList();
});

final myLeaveRequestsProvider =
    FutureProvider.autoDispose<List<LeaveRequestItem>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/leaves/my-requests');
  return _asList(res.data).map(LeaveRequestItem.fromJson).toList();
});

final pendingLeaveRequestsProvider =
    FutureProvider.autoDispose<List<LeaveRequestItem>>((ref) async {
  final api = ref.watch(apiClientProvider);
  try {
    final res = await api.get<dynamic>('/hr/leaves/pending');
    return _asList(res.data).map(LeaveRequestItem.fromJson).toList();
  } catch (_) {
    // Non-managers may receive 403 on pending approvals.
    return const [];
  }
});

final attendanceProvider = FutureProvider.autoDispose
    .family<AttendanceData, String>((ref, month) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/hr/attendance', params: {'month': month});
  final data = res.data;
  if (data is Map<String, dynamic>) {
    final rawRecords = data['records'];
    final rawSummary = data['summary'];
    return AttendanceData(
      records: _asList(rawRecords).map(AttendanceRecord.fromJson).toList(),
      summary: rawSummary is Map<String, dynamic>
          ? AttendanceSummary.fromJson(rawSummary)
          : const AttendanceSummary(),
    );
  }
  return const AttendanceData(
    records: [],
    summary: AttendanceSummary(),
  );
});

final hrEmployeesProvider =
    FutureProvider.autoDispose<List<HrEmployee>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final res = await api.get<dynamic>('/employees');
  return _asList(res.data).map(HrEmployee.fromJson).toList();
});
