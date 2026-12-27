export default function SettingToggle({ as: Button = 'button', className, icon, children, ...props }) {
  return (
    <Button type="button" className={'setting-toggle ' + className} {...props}>
      {icon}
      <span>{children}</span>
      <i aria-hidden="true" />
    </Button>
  )
}
