import { Button } from '@/components/core/button';

type PrimaryButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
};

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  accessibilityHint,
}: PrimaryButtonProps) {
  return (
    <Button
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      label={label}
      loading={loading}
      onPress={onPress}
    />
  );
}
