/**
 * Mẫu mail ứng viên sửa được (thuần, không I/O): biến `{ten_bien}`, mẫu mặc định,
 * dựng biến từ DraftInput, render, kiểm tra khi lưu, dữ liệu mẫu cho xem trước.
 * Mẫu mặc định render ra đúng văn bản cũ của buildDraft (xem hr-email-templates.test.ts),
 * trừ `offer` (đổi có chủ đích 2026-10-28: thư mời nhận việc PDF đính kèm, thân mail không lộ lương).
 */

import {
  KIND_LABEL,
  MBTI_TEST_URL,
  buildSignature,
  HIRING_EMAIL,
  formatInterviewLong,
  holdReplyBy,
  whereLines,
  isCandidateKind,
  type CandidateEmailKind,
  type DraftInput,
} from "./hr-email-base.ts";
import { OFFER_LINK_PLACEHOLDER } from "./offer-link.ts";

export type EmailTemplate = { subject: string; body: string };

export const COMMON_VARS = ["ten_ung_vien", "vi_tri", "chu_ky"];

export const KIND_VARS: Record<CandidateEmailKind, string[]> = {
  interview_invite: [...COMMON_VARS, "vong", "thoi_gian_pv", "hinh_thuc_pv", "doan_mbti"],
  interview_reschedule: [...COMMON_VARS, "vong", "thoi_gian_pv", "hinh_thuc_pv"],
  interview_cancel: [...COMMON_VARS, "cau_huy", "thoi_gian_cu"],
  test_assignment: [...COMMON_VARS, "link_bai_test"],
  rejection: [...COMMON_VARS, "doan_bai_test"],
  offer: [
    ...COMMON_VARS,
    "chuc_danh", "ngay_bat_dau", "thoi_gian_lam_viec", "dia_diem", "han_xac_nhan", "nguoi_lien_he", "ten_file",
    "muc_luong", "link_xac_nhan",
  ],
  application_received: [...COMMON_VARS],
  on_hold: [...COMMON_VARS, "han_phan_hoi"],
  position_filled: [...COMMON_VARS],
  position_paused: [...COMMON_VARS],
  duplicate_rejection: [...COMMON_VARS, "ngay_ung_tuyen_truoc", "ngay_duoc_nop_lai", "cau_gioi_thieu"],
  freelance_received: [...COMMON_VARS],
  freelance_not_open: [...COMMON_VARS],
  offer_declined: [...COMMON_VARS],
  onboard_reminder: [
    ...COMMON_VARS,
    "thu_ngay", "ngay_bat_dau", "dia_diem", "viec_can_lam", "giay_to", "lich_ngay_dau", "nguoi_lien_he",
  ],
  response_expired: [...COMMON_VARS],
};

/** Biến còn hợp lệ (mẫu cũ không lỗi) nhưng không gợi ý chèn trong tab Mẫu mail. */
export const HIDDEN_VARS: ReadonlySet<string> = new Set(["muc_luong"]);

export const VAR_HELP: Record<string, string> = {
  ten_ung_vien: "Tên ứng viên (trống → “bạn”)",
  vi_tri: "Tên vị trí ứng tuyển",
  chu_ky: "Chữ ký TD Games Studio — Phòng Nhân sự",
  vong: "“ (vòng N)” khi từ vòng 2 trở đi, vòng 1 để trống",
  thoi_gian_pv: "Giờ phỏng vấn, kèm “(giờ Việt Nam)”; chưa có lịch → “(HR bổ sung)”",
  hinh_thuc_pv: "Các dòng hình thức, link Meet hoặc địa chỉ + bản đồ",
  doan_mbti: "Đoạn nhờ làm trắc nghiệm MBTI (trống nếu ứng viên đã có kết quả)",
  cau_huy: "Câu báo huỷ (có giờ cũ nếu biết)",
  thoi_gian_cu: "Giờ phỏng vấn cũ (trống nếu không biết)",
  link_bai_test: "Link đề bài & nộp bài",
  doan_bai_test: "Đoạn cảm ơn đã làm bài test + kết quả bài test (trống nếu ứng viên chưa nộp bài test)",
  muc_luong: "Không còn dùng — luôn “…” (lương nằm trong file PDF)",
  ngay_bat_dau: "Giờ + ngày bắt đầu từ thư mời, vd “8:45, Thứ Hai 12/10/2026”",
  chuc_danh: "Chức danh trong thư mời (trống → tên vị trí)",
  thoi_gian_lam_viec: "Thời gian làm việc trong thư mời",
  dia_diem: "Địa điểm làm việc trong thư mời",
  han_xac_nhan: "Hạn xác nhận offer, vd “Thứ Sáu 30/10/2026”",
  nguoi_lien_he: "Người liên hệ: tên · SĐT · email (Kế toán/HR gửi → chính người đó; Sếp gửi → Kế toán)",
  link_xac_nhan: "Link ứng viên bấm Xác nhận / Từ chối (hệ thống điền mã thật lúc gửi)",
  ten_file: "Tên file thư mời nhận việc đính kèm (PDF)",
  han_phan_hoi: "Hạn TD Games phản hồi = ngày gửi + 5 ngày làm việc, vd “Thứ Sáu 13/11/2026”",
  ngay_ung_tuyen_truoc: "Ngày ứng viên nộp hồ sơ lần trước cho vị trí này, vd “02/09/2026”",
  ngay_duoc_nop_lai: "Ngày được ứng tuyển lại vị trí này (6 tháng sau kết quả lần trước)",
  thu_ngay: "Thứ + ngày đi làm, vd “Thứ Hai 07/12”; gửi hôm trước ngày đi làm → “ngày mai (Thứ Hai 07/12)”",
  viec_can_lam: "Việc cần làm trước ngày đi làm, theo tiến độ trên TD Games Platform (không chứa link)",
  giay_to: "Giấy tờ cần chuẩn bị trong thư mời (“Không có” nếu thư không ghi)",
  lich_ngay_dau: "Lịch trình ngày đầu trong thư mời, mỗi dòng “giờ nội dung” (trống nếu thư không có)",
  cau_gioi_thieu: "Câu “Lần trước bạn ứng tuyển qua giới thiệu của …” (trống nếu không qua giới thiệu)",
};

export const DEFAULT_TEMPLATES: Record<CandidateEmailKind, EmailTemplate> = {
  interview_invite: {
    subject: "Thư mời phỏng vấn — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã ứng tuyển vị trí {vi_tri} tại TD Games. Chúng mình rất vui được mời bạn tham gia buổi phỏng vấn{vong}:",
      "- Thời gian: {thoi_gian_pv}\n{hinh_thuc_pv}",
      "{doan_mbti}",
      "Bạn vui lòng trả lời mail này để xác nhận tham gia. Nếu khung giờ trên chưa phù hợp, cứ báo lại để chúng mình sắp xếp lịch khác nhé.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  interview_reschedule: {
    subject: "Thay đổi lịch phỏng vấn — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Lịch phỏng vấn{vong} vị trí {vi_tri} của bạn đã được cập nhật như sau:",
      "- Thời gian mới: {thoi_gian_pv}\n{hinh_thuc_pv}",
      "Xin lỗi bạn vì sự thay đổi này. Bạn vui lòng trả lời mail để xác nhận lịch mới giúp chúng mình nhé.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  interview_cancel: {
    subject: "Huỷ lịch phỏng vấn — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "{cau_huy}",
      "Chúng mình xin lỗi vì sự bất tiện này và sẽ liên hệ lại với bạn nếu có lịch mới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  test_assignment: {
    subject: "Bài test — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã quan tâm tới vị trí {vi_tri} tại TD Games. Bước tiếp theo, chúng mình gửi bạn một bài test nhỏ.",
      "Đề bài và chỗ nộp bài ở đây: {link_bai_test}",
      "Khi mở link, bạn chọn giúp chúng mình ngày dự kiến nộp bài để tiện theo dõi. Nếu có câu hỏi về đề, cứ trả lời mail này nhé.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  rejection: {
    subject: "Kết quả ứng tuyển — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã dành thời gian ứng tuyển vị trí {vi_tri} tại TD Games.",
      "{doan_bai_test}",
      "Sau khi cân nhắc, chúng mình rất tiếc chưa thể tiếp tục cùng bạn ở thời điểm này. Hồ sơ của bạn sẽ được lưu lại và chúng mình sẽ liên hệ khi có vị trí phù hợp hơn.",
      "Chúc bạn nhiều thành công trên con đường sắp tới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  offer: {
    subject: "[TD Games] Thư mời nhận việc — {vi_tri}",
    body: [
      "Xin chào {ten_ung_vien},",
      "Thay mặt TD Games, cảm ơn bạn đã dành thời gian tham gia quá trình tuyển dụng. Sau quá trình cân nhắc kỹ, chúng tôi rất vui thông báo bạn đã vượt qua vòng phỏng vấn và được lựa chọn cho vị trí {vi_tri}.",
      [
        "- Chức danh: {chuc_danh}",
        "- Ngày bắt đầu: {ngay_bat_dau}",
        "- Thời gian làm việc: {thoi_gian_lam_viec}",
        "- Địa điểm: {dia_diem}",
        "- Chế độ đãi ngộ: Xem chi tiết trong file đính kèm",
      ].join("\n"),
      "File đính kèm “{ten_file}”: mức lương, phụ cấp, thời gian thử việc, phúc lợi, giấy tờ cần chuẩn bị và lịch trình ngày đầu đi làm.",
      "Bạn vui lòng xác nhận nhận việc hoặc từ chối trước {han_xac_nhan} tại: {link_xac_nhan}",
      "Nếu có câu hỏi về công việc, vị trí hay chế độ, bạn liên hệ:\n{nguoi_lien_he}",
      "TD Games rất mong được chào đón bạn trở thành một phần của đội ngũ!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  application_received: {
    subject: "[TD Games] Đã nhận hồ sơ ứng tuyển — {vi_tri}",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games. Chúng mình đã nhận được hồ sơ của bạn.",
      "Bộ phận tuyển dụng sẽ xem xét hồ sơ và phản hồi bạn sớm nhất có thể. Trong thời gian này, nếu cần bổ sung thông tin (CV, portfolio…) hoặc có câu hỏi, bạn cứ trả lời trực tiếp email này nhé.",
      "TD Games sẽ phản hồi kết quả cho bạn trong vòng 5 ngày làm việc.",
      "Chúc bạn một ngày tốt lành!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  on_hold: {
    subject: "Hồ sơ ứng tuyển đang được xem xét — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã dành thời gian ứng tuyển vị trí {vi_tri} tại TD Games.",
      "Hiện vị trí này đang trong giai đoạn đánh giá hồ sơ. Chúng mình sẽ phản hồi kết quả cho bạn trước {han_phan_hoi}.",
      "Trong thời gian này, nếu có câu hỏi hoặc muốn bổ sung thông tin (CV, portfolio…), bạn cứ trả lời trực tiếp email này nhé.",
      "Chúc bạn một ngày tốt lành!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  position_filled: {
    subject: "Thông tin vị trí ứng tuyển — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã dành thời gian quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.",
      "Chúng mình xin báo vị trí này đã tìm được ứng viên phù hợp ở thời điểm hiện tại. TD Games sẽ lưu hồ sơ của bạn và chủ động liên hệ khi có cơ hội phù hợp.",
      "Chúc bạn nhiều may mắn và thành công trên con đường sắp tới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  position_paused: {
    subject: "Thông tin vị trí ứng tuyển — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã dành thời gian quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.",
      "Chúng mình xin báo vị trí này hiện đang tạm dừng tuyển. TD Games sẽ lưu hồ sơ của bạn và liên hệ khi vị trí mở lại hoặc có cơ hội phù hợp.",
      "Chúc bạn nhiều may mắn và thành công trên con đường sắp tới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  offer_declined: {
    subject: "Xác nhận thông tin offer — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "TD Games đã nhận được phản hồi của bạn về việc không tiếp tục nhận offer vị trí {vi_tri}. Chúng mình tôn trọng quyết định của bạn và xác nhận thư mời nhận việc trước đó không còn hiệu lực.",
      "Cảm ơn bạn đã dành thời gian cho quá trình tuyển dụng. TD Games sẽ lưu hồ sơ của bạn — nếu sau này bạn muốn quay lại hoặc có câu hỏi, cứ trả lời email này nhé.",
      "Chúc bạn mọi điều tốt đẹp!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  onboard_reminder: {
    subject: "[TD Games] Hẹn gặp bạn {thu_ngay} — {vi_tri}",
    body: [
      "Chào {ten_ung_vien},",
      "TD Games rất mong được gặp bạn lúc {ngay_bat_dau} tại {dia_diem}.",
      "Để ngày đầu suôn sẻ, bạn hoàn tất giúp trước khi đến:\n{viec_can_lam}\n- Tạo tài khoản ClickUp (công cụ quản lý công việc của team) tại https://clickup.com/ bằng email công việc, để team thêm bạn vào không gian làm việc trước ngày đầu.",
      "Giấy tờ cần chuẩn bị: {giay_to}",
      "Lịch ngày đầu:\n{lich_ngay_dau}",
      "Nếu cần hỗ trợ, bạn liên hệ: {nguoi_lien_he}",
      "Hẹn gặp bạn!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  // Tự động khi hồ sơ New/Reviewing quá 5 ngày làm việc chưa phản hồi (sếp chốt 2026-12-04, hr-expire.ts).
  // Không nhắc số ngày → dùng được cho cả hồ sơ cũ.
  response_expired: {
    subject: "Thông tin hồ sơ ứng tuyển — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.",
      "Rất tiếc ở thời điểm này TD Games chưa thể tiếp tục với hồ sơ của bạn cho vị trí này. Chúng mình đã lưu hồ sơ và sẽ chủ động liên hệ lại khi có cơ hội phù hợp. Bạn vẫn có thể ứng tuyển các vị trí khác đang tuyển bất cứ lúc nào.",
      "Chúc bạn nhiều thành công!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  duplicate_rejection: {
    subject: "Thông tin hồ sơ ứng tuyển — {vi_tri} | TD Games",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã tiếp tục quan tâm tới vị trí {vi_tri} tại TD Games.",
      "Chúng mình ghi nhận bạn đã ứng tuyển vị trí này vào ngày {ngay_ung_tuyen_truoc} và đã nhận kết quả từ chúng mình.",
      "{cau_gioi_thieu}",
      "Để mỗi hồ sơ được xem xét kỹ, TD Games chưa nhận lại hồ sơ cho cùng vị trí trong thời gian này. Bạn có thể ứng tuyển lại vị trí {vi_tri} từ ngày {ngay_duoc_nop_lai}, hoặc ứng tuyển các vị trí khác đang tuyển bất cứ lúc nào.",
      "Nếu có thắc mắc, bạn cứ trả lời trực tiếp email này nhé.",
      "Chúc bạn nhiều thành công trên con đường sắp tới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
  freelance_received: {
    subject: "[TD Games] Đã nhận hồ sơ cộng tác freelance — {vi_tri}",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} theo hình thức freelance tại TD Games. Chúng mình đã nhận được hồ sơ của bạn.",
      "Bộ phận tuyển dụng sẽ xem xét hồ sơ, nếu phù hợp chúng mình sẽ chủ động liên hệ lại với bạn để trao đổi thêm về dự án và cách cộng tác.",
      "Trong thời gian này, nếu muốn bổ sung thông tin (portfolio, CV, mức rate…) hoặc có câu hỏi, bạn cứ trả lời trực tiếp email này nhé.",
      "Chúc bạn một ngày tốt lành!",
      "{chu_ky}",
    ].join("\n\n"),
  },
  freelance_not_open: {
    subject: "[TD Games] Thông tin hồ sơ ứng tuyển — {vi_tri}",
    body: [
      "Chào {ten_ung_vien},",
      "Cảm ơn bạn đã quan tâm và ứng tuyển vị trí {vi_tri} tại TD Games.",
      "Hiện tại vị trí này chưa mở hình thức cộng tác freelance. TD Games sẽ lưu lại thông tin liên hệ và hồ sơ của bạn, khi có nhu cầu cộng tác freelance phù hợp chúng mình sẽ chủ động liên hệ lại.",
      "Nếu có câu hỏi, bạn cứ trả lời trực tiếp email này nhé.",
      "Chúc bạn nhiều thành công trên con đường sắp tới.",
      "{chu_ky}",
    ].join("\n\n"),
  },
};

export const TEST_REJECTION_PARAGRAPH =
  "Chúng mình cũng cảm ơn bạn đã đầu tư thời gian và công sức cho bài test. Team đã xem kỹ bài làm của bạn, tuy nhiên kết quả lần này chưa đáp ứng được yêu cầu của vị trí.";

/** Giá trị biến cho một bản nháp. Có đủ mọi biến; biến không thuộc loại thì validate đã chặn khi lưu. */
export function templateVars(input: DraftInput): Record<string, string> {
  const i = input.interview ?? null;
  return {
    ten_ung_vien: input.candidateName.trim() || "bạn",
    vi_tri: input.jobTitle.trim() || "vị trí bạn ứng tuyển",
    chu_ky: buildSignature(input.support),
    vong: i && i.round > 1 ? ` (vòng ${i.round})` : "",
    thoi_gian_pv: i ? `${formatInterviewLong(i.scheduledAt)} (giờ Việt Nam)` : "(HR bổ sung)",
    hinh_thuc_pv: i ? whereLines(i).join("\n") : "",
    doan_mbti: input.hasMbti
      ? ""
      : `Trước buổi phỏng vấn, bạn dành khoảng 10 phút làm giúp bài trắc nghiệm tính cách MBTI tại: ${MBTI_TEST_URL}\nLàm xong, bạn trả lời mail này kèm link (hoặc ảnh chụp) trang kết quả nhé.`,
    thoi_gian_cu: input.prevScheduledAt ? formatInterviewLong(input.prevScheduledAt) : "",
    cau_huy: input.prevScheduledAt
      ? `Buổi phỏng vấn vị trí ${input.jobTitle.trim() || "vị trí bạn ứng tuyển"} vào lúc ${formatInterviewLong(input.prevScheduledAt)} đã được huỷ.`
      : `Buổi phỏng vấn vị trí ${input.jobTitle.trim() || "vị trí bạn ứng tuyển"} đã được huỷ.`,
    link_bai_test: input.testUrl ?? "(HR bổ sung link)",
    // Từ chối sau khi đã nộp bài test (sếp chốt 2026-11-07): cảm ơn riêng công làm bài.
    doan_bai_test: input.testSubmitted ? TEST_REJECTION_PARAGRAPH : "",
    han_phan_hoi: input.replyBy?.trim() || holdReplyBy(new Date()),
    ngay_ung_tuyen_truoc: input.duplicate?.prevAppliedAt ?? "…",
    ngay_duoc_nop_lai: input.duplicate?.reapplyFrom ?? "…",
    cau_gioi_thieu: input.duplicate?.referrerName?.trim()
      ? `Lần trước bạn ứng tuyển qua giới thiệu của ${input.duplicate.referrerName.trim()}.`
      : "",
    ...offerVars(input),
    ...reminderVars(input),
  };
}

function reminderVars(input: DraftInput): Record<string, string> {
  const r = input.reminder ?? null;
  const v = (s: string | undefined) => s?.trim() || "…";
  return {
    thu_ngay: v(r?.thuNgay),
    // Có `reminder` thì ưu tiên giờ + ngày của lời nhắc (offerVars cũng đặt ngay_bat_dau từ `offer`).
    ...(r?.start?.trim() ? { ngay_bat_dau: r.start.trim() } : {}),
    ...(r?.location?.trim() ? { dia_diem: r.location.trim() } : {}),
    viec_can_lam: v(r?.todo),
    giay_to: v(r?.documents),
    lich_ngay_dau: r?.schedule?.trim() ?? "",
    ...(r?.contact?.trim() ? { nguoi_lien_he: r.contact.trim() } : {}),
  };
}

const HR_FALLBACK_CONTACT = `Phòng Nhân sự · ${HIRING_EMAIL}`;

function offerVars(input: DraftInput): Record<string, string> {
  const o = input.offer ?? null;
  const v = (s: string | undefined) => s?.trim() || "…";
  return {
    // Không còn dùng: lương chỉ nằm trong file PDF, thân mail không bao giờ có số.
    muc_luong: "…",
    // Bản nháp luôn là chỗ giữ; mã thật chỉ sinh lúc gửi (route emails POST).
    link_xac_nhan: OFFER_LINK_PLACEHOLDER,
    ngay_bat_dau: o?.start?.trim() || v(o?.startDate),
    chuc_danh: o?.title?.trim() || input.jobTitle.trim() || "vị trí bạn ứng tuyển",
    thoi_gian_lam_viec: v(o?.workingHours),
    dia_diem: v(o?.location),
    han_xac_nhan: v(o?.confirmBy),
    nguoi_lien_he: o?.contact?.trim() || HR_FALLBACK_CONTACT,
    ten_file: v(o?.fileName),
  };
}

export type OfferContactUser = {
  role: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  disabled?: boolean;
  created_at?: string | null;
};

function contactLine(u: OfferContactUser): string {
  return [u.display_name, u.phone, u.email].map((x) => (x ?? "").trim()).filter(Boolean).join(" · ");
}

/**
 * Người liên hệ trong mail offer: người gửi là Kế toán/HR → chính người đó; vai khác (Sếp…) →
 * tài khoản Kế toán đầu tiên chưa khoá (theo created_at); không có → Phòng Nhân sự.
 * Định dạng "{tên} · {SĐT} · {email}", bỏ phần trống.
 */
export function offerContact(sender: OfferContactUser | null, users: OfferContactUser[]): string {
  const u = offerContactUser(sender, users);
  return (u && contactLine(u)) || HR_FALLBACK_CONTACT;
}

/** Tài khoản đứng tên liên hệ của mail offer (luật như `offerContact`); không có → null. */
export function offerContactUser<T extends OfferContactUser>(sender: T | null, users: T[]): T | null {
  if (sender && (sender.role === "accountant" || sender.role === "hr") && contactLine(sender)) return sender;
  return (
    users
      .filter((u) => u.role === "accountant" && !u.disabled)
      .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))
      .find((u) => !!contactLine(u)) ?? null
  );
}

const VAR_RE = /\{([a-zA-Z0-9_]+)\}/g;

function fill(s: string, vars: Record<string, string>): string {
  return s.replace(VAR_RE, (m, k: string) => (Object.hasOwn(vars, k) ? vars[k] : m));
}

/** Thay `{x}` bằng vars[x] (một lượt, giá trị không bị thay tiếp); biến không có giữ nguyên chữ. */
export function renderTemplate(tpl: EmailTemplate, vars: Record<string, string>): { subject: string; text: string } {
  const subject = fill(tpl.subject, vars).replace(/\s*\n\s*/g, " ").trim();
  const text = fill(tpl.body, vars)
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { subject, text };
}

/** Lỗi tiếng Việt (nêu tên biến) hoặc null nếu mẫu hợp lệ. */
export function validateTemplate(kind: string, subject: string, body: string): string | null {
  if (!isCandidateKind(kind)) return "Loại mẫu không hợp lệ";
  if (typeof subject !== "string" || subject.trim().length < 1 || subject.length > 200) {
    return "Tiêu đề phải từ 1 đến 200 ký tự";
  }
  if (typeof body !== "string" || body.trim().length < 1 || body.length > 10000) {
    return "Nội dung phải từ 1 đến 10000 ký tự";
  }
  if (subject.replace(VAR_RE, "").trim().length < 1) return "Tiêu đề cần có chữ cố định, không chỉ gồm biến";
  const allowed = new Set(KIND_VARS[kind]);
  const nearMiss = "Viết biến đúng dạng {ten_ung_vien} (không dấu cách, không ngoặc kép, viết thường)";
  for (const text of [subject, body]) {
    if (/\{\{|\}\}/.test(text)) return nearMiss;
    for (const m of text.matchAll(/\{([^{}\n]*)\}/g)) {
      if (!/^[a-zA-Z0-9_]+$/.test(m[1]) && /^\s*[\p{L}_][\p{L}\p{N}_ ]*$/u.test(m[1].trimEnd())) return nearMiss;
      if (/[A-Z]/.test(m[1]) && /^[a-zA-Z0-9_]+$/.test(m[1])) return nearMiss;
    }
    for (const m of text.matchAll(VAR_RE)) {
      if (!allowed.has(m[1])) return `Biến {${m[1]}} không dùng được trong mẫu ${KIND_LABEL[kind]}`;
    }
  }
  return null;
}

/** Dữ liệu mẫu cho xem trước trong tab "Mẫu mail". */
export function SAMPLE_DRAFT_INPUT(kind: CandidateEmailKind): DraftInput {
  const base: DraftInput = {
    kind,
    candidateName: "Nguyễn Văn A",
    jobTitle: "2D Game Artist",
    support: { name: "Nguyễn Thị Minh Phương", phone: "0385456273" },
  };
  const interview = {
    scheduledAt: "2026-11-02T08:30:00.000Z",
    mode: "online" as const,
    meetUrl: "https://meet.google.com/abc-defg-hij",
    round: 1,
  };
  switch (kind) {
    case "interview_invite":
    case "interview_reschedule":
      return { ...base, interview, hasMbti: false };
    case "interview_cancel":
      return { ...base, prevScheduledAt: "2026-11-02T08:30:00.000Z" };
    case "test_assignment":
      return { ...base, testUrl: "https://tdgamestudio.com/test/mau-xem-truoc" };
    case "rejection":
      // Xem trước có đoạn bài test để HR thấy (ứng viên chưa nộp bài test thì đoạn này tự ẩn).
      return { ...base, testSubmitted: true };
    case "on_hold":
      return { ...base, replyBy: "Thứ Sáu 13/11/2026" };
    case "duplicate_rejection":
      return { ...base, duplicate: { prevAppliedAt: "02/09/2026", reapplyFrom: "02/03/2027", referrerName: "Mai Hà" } };
    case "onboard_reminder":
      return {
        ...base,
        reminder: {
          thuNgay: "ngày mai (Thứ Ba 01/12)",
          start: "8:45, Thứ Ba 01/12/2026",
          location: "Văn phòng TD Games – Tầng 4, 505 Minh Khai, Hai Bà Trưng, Hà Nội",
          todo: "- Hoàn tất các bước trong mail mời của TD Games (nếu có)",
          documents: "CCCD bản photo, Giấy khám sức khoẻ",
          schedule: "- 8:45 – 9:00 Ổn định vị trí, chuẩn bị bắt đầu\n- 13:00 – 17:00 Làm việc",
          contact: "Ms. Thảo (Đào Thị Xuân Thảo) · 0964525584 · ketoan@tdconsulting.vn",
        },
      };
    case "offer":
      return {
        ...base,
        offer: {
          title: "2D Game Artist",
          start: "8:45, Thứ Ba 01/12/2026",
          workingHours: "Từ thứ Hai đến thứ Sáu, 8:30 – 17:30",
          location: "Văn phòng TD Games – Tầng 4, 505 Minh Khai, Hai Bà Trưng, Hà Nội",
          confirmBy: "Thứ Sáu 27/11/2026",
          contact: "Ms. Thảo (Đào Thị Xuân Thảo) · 0964525584 · ketoan@tdconsulting.vn",
          fileName: "Thư mời nhận việc - Nguyễn Văn A.pdf",
        },
      };
    default:
      return base;
  }
}
