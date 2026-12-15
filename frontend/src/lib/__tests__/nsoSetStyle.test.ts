import { describe, it, expect } from 'vitest'
import { nsoConfigToSet } from '../nsoSetStyle'

const wrap = (body: string, name = 'r1') => `devices {\n    device ${name} {\n        config {\n${body}\n        }\n    }\n}\n`

describe('nsoConfigToSet', () => {
  it('drops the NSO devices/device/config wrapper and the Junos configuration root', () => {
    const cli = wrap(`            configuration {
                version 23.4R2-S4.11;
                system {
                    host-name            r1;
                    management-instance;
                    authentication-order [ tacplus password ];
                    name-server 192.0.2.53 {
                        routing-instance mgmt_junos;
                    }
                }
            }`)
    expect(nsoConfigToSet(cli).split('\n')).toEqual([
      'set version 23.4R2-S4.11',
      'set system host-name r1',
      'set system management-instance',
      'set system authentication-order tacplus',
      'set system authentication-order password',
      'set system name-server 192.0.2.53 routing-instance mgmt_junos',
    ])
  })

  it('keeps quoted values whole, including braces, semicolons and escaped quotes', () => {
    const cli = wrap(`            interface et-0/0/1 {
                description "UPLINK | core { a; b }";
                alias "say \\"hi\\"";
            }`)
    expect(nsoConfigToSet(cli).split('\n')).toEqual([
      'set interface et-0/0/1 description "UPLINK | core { a; b }"',
      'set interface et-0/0/1 alias "say \\"hi\\""',
    ])
  })

  it('emits empty containers and key-only list entries as their own line', () => {
    const cli = wrap(`            services {
                netconf {
                    ssh {
                    }
                }
            }
            prefix-list MGMT {
                prefix-list-item 192.0.2.0/24;
            }`)
    expect(nsoConfigToSet(cli).split('\n')).toEqual([
      'set services netconf ssh',
      'set prefix-list MGMT prefix-list-item 192.0.2.0/24',
    ])
  })

  it('works for any NED and for text without the NSO wrapper', () => {
    expect(nsoConfigToSet('hostname leaf1;\ninterface Ethernet 1 {\n    mtu 9214;\n}\n')).toBe('set hostname leaf1\nset interface Ethernet 1 mtu 9214')
  })

  it('returns an empty string for an empty device', () => {
    expect(nsoConfigToSet('devices {\n    device r1 {\n    }\n}\n')).toBe('')
  })

  it('Junos reads as native set: the NED list keywords Junos hides are dropped', () => {
    const cli = wrap(`            configuration {
                interfaces {
                    interface ae1 {
                        mtu 9192;
                        unit 0 {
                            family {
                                inet {
                                    address 192.0.2.1/31;
                                }
                            }
                        }
                    }
                }
                routing-instances {
                    instance MGMT {
                        instance-type virtual-router;
                    }
                }
                vlans {
                    vlan V100 {
                        vlan-id 100;
                    }
                }
                policy-options {
                    prefix-list MGMT {
                        prefix-list-item 192.0.2.0/24;
                    }
                }
                protocols {
                    lldp {
                        interface all;
                    }
                }
            }`)
    expect(nsoConfigToSet(cli).split('\n')).toEqual([
      'set interfaces ae1 mtu 9192',
      'set interfaces ae1 unit 0 family inet address 192.0.2.1/31',
      'set routing-instances MGMT instance-type virtual-router',
      'set vlans V100 vlan-id 100',
      'set policy-options prefix-list MGMT 192.0.2.0/24',
      'set protocols lldp interface all',
    ])
  })

  it('leaves other NEDs\' keywords alone', () => {
    expect(nsoConfigToSet('interfaces {\n    interface Ethernet1 {\n        mtu 9214;\n    }\n}\n')).toBe('set interfaces interface Ethernet1 mtu 9214')
  })
})
