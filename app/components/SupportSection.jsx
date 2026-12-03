// "Need help?" box shown on Home and Settings.
export const SUPPORT_EMAIL = "tanushree@wareinnovations.com";

export function SupportSection() {
  return (
    <s-section heading="Need help?">
      <s-stack direction="block" gap="small-200">
        <s-text>
          {"Questions, problems or ideas? Email us and we'll get back to you."}
        </s-text>
        <s-link href={`mailto:${SUPPORT_EMAIL}`} target="_blank">
          {SUPPORT_EMAIL}
        </s-link>
      </s-stack>
    </s-section>
  );
}
