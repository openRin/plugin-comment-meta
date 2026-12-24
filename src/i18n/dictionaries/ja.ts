export const commentMetaAdmin = {
  commentMeta: {
    title: "コメント地域・端末情報",
    description:
      "公開コメントに地域・OS・ブラウザを表示します（IPアドレスは公開画面に表示されません）。",
    publicSection: "公開表示設定",
    locationLabel: "地域の粒度",
    locOff: "非表示",
    locCountry: "国コードのみ",
    locRegion: "都道府県・州と国",
    locCity: "都市と国",
    showOsLabel: "OS を表示",
    showBrowserLabel: "ブラウザを表示",
    privacySection: "管理画面の IP 保持とプライバシー",
    adminIpModeLabel: "管理画面での IP 保持ポリシー",
    ipOff: "IP を保存しない（最も厳格）",
    ipMasked: "マスク済みサブネットのみ保存（IPv4 /24、IPv6 /48）",
    ipFull: "完全な IP アドレスを保存",
    gdprNoticeMasked:
      "マスク済みサブネットは識別性を低減しますが、GDPR 等の法域では個人データとみなされる場合があります。対象地域に提供する場合はプライバシーポリシーで明示してください。",
    gdprNoticeFull:
      "GDPR・法的リスクに関する注意: 完全な IP アドレスは EU GDPR および類似のプライバシー法における個人データに該当します。有効化する場合は法的根拠、通知、最小限保持、削除対応などの義務を自己責任で履行してください。",
    purgeIpsBtn: "保存済み IP を一括消去",
    purgeConfirmTitle: "保存済みの IP をすべて消去しますか？",
    purgeConfirmDesc:
      "解析済みの地域・OS・ブラウザ情報は保持したまま、保存済みの IP 記録を消去します。",
    purgeConfirmBtn: "消去する",
    purgedNotice: "{{count}} 件の IP 記録を消去しました",
    purgeFailed: "保存済み IP の消去に失敗しました",
    saveSettings: "設定を保存",
    savedNotice: "コメント地域・端末情報の設定を保存しました",
    saveFailed: "設定の保存に失敗しました",
    loadFailed: "設定の読み込みに失敗しました",
    cancel: "キャンセル",
    adminIpTooltip: "管理者のみ閲覧可能な IP 記録",
  },
} as const;
