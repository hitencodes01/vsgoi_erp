// The app's checkbox. The real input is hidden and the .box beside it is what you see, so both must be present.
export default function Check({ checked, onChange, children, className = '', ...rest }) {
  return (
    <label className={`check ${className}`}>
      <input type="checkbox" checked={checked} onChange={onChange} {...rest} />
      <span className="box" />
      {children}
    </label>
  );
}
